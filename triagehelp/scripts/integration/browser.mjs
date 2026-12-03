/*
 * 통합시험 도구 — 빌드 결과(dist)를 띄우는 작은 웹서버와, PC에 깔린 Chrome·Edge를 조작하는 함수.
 * 추가 설치 없이 Node.js 내장 기능(http, WebSocket)과 브라우저의 원격 디버깅 기능(CDP)만 쓴다.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// ─────────────────────────────────────────────
// 1. 빌드 결과(dist)를 보여 주는 웹서버
// ─────────────────────────────────────────────
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
}

export function serveDist(distDir) {
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    let file = normalize(join(distDir, path === '/' ? 'index.html' : path))
    if (!file.startsWith(normalize(distDir)) || !existsSync(file)) file = join(distDir, 'index.html')
    res.writeHead(200, { 'Content-Type': CONTENT_TYPES[extname(file)] || 'application/octet-stream' })
    res.end(readFileSync(file))
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    resolve({ url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() })
  }))
}

// ─────────────────────────────────────────────
// 2. 브라우저 찾기와 실행
// ─────────────────────────────────────────────
const BROWSER_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
]

export function findBrowser() {
  const found = BROWSER_CANDIDATES.find((path) => path && existsSync(path))
  if (!found) throw new Error('Chrome 또는 Edge를 찾지 못했습니다. CHROME_PATH 환경 변수로 위치를 알려 주세요.')
  return found
}

/** 화면 없는(headless) 브라우저를 켜고, 원격 조작용 탭 하나를 돌려준다. */
export async function launchBrowser(browserPath) {
  const profileDir = mkdtempSync(join(tmpdir(), 'triagehelp-it-'))
  const args = ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profileDir}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--lang=ko-KR', 'about:blank']
  if (process.platform === 'linux') args.push('--no-sandbox')   // GitHub Actions(리눅스)에서 필요
  const proc = spawn(browserPath, args, { stdio: 'ignore' })

  // 브라우저가 원격 조작 포트를 파일(DevToolsActivePort)에 적을 때까지 기다린다
  const portFile = join(profileDir, 'DevToolsActivePort')
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100)
  const port = readFileSync(portFile, 'utf8').split('\n')[0].trim()

  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
  const pageTarget = targets.find((t) => t.type === 'page')
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()
  const page = await connectPage(pageTarget.webSocketDebuggerUrl)

  const close = async () => {
    page.close()
    proc.kill()
    await sleep(500)
    try { rmSync(profileDir, { recursive: true, force: true }) } catch { /* 임시 폴더 정리 실패는 무시 */ }
  }
  return { page, browserName: version.Browser, close }
}

// ─────────────────────────────────────────────
// 3. 탭 조작 (CDP 메시지를 주고받는 얇은 포장)
// ─────────────────────────────────────────────
async function connectPage(wsUrl) {
  const ws = new WebSocket(wsUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })

  let nextId = 1
  const waiting = new Map()          // 보낸 명령 id → 응답을 기다리는 함수
  const listeners = []               // 브라우저가 보내는 사건(콘솔, 요청 등)을 받는 함수
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data)
    if (msg.id && waiting.has(msg.id)) {
      const { resolve, reject } = waiting.get(msg.id)
      waiting.delete(msg.id)
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result)
    } else if (msg.method) {
      listeners.forEach((fn) => fn(msg.method, msg.params))
    }
  }

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++
    waiting.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })

  /** 페이지 안에서 함수를 실행하고 결과(JSON으로 바꿀 수 있는 값)를 돌려받는다. */
  const run = async (fn, ...args) => {
    const expression = `(${fn.toString()})(...${JSON.stringify(args)})`
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (exceptionDetails) throw new Error(`페이지 안 오류: ${exceptionDetails.exception?.description || exceptionDetails.text}`)
    return result.value
  }

  return {
    send,
    run,
    on: (fn) => listeners.push(fn),
    /** 주소를 열고 화면이 그려질 때까지 기다린다 */
    async open(url, readySelector) {
      await send('Page.navigate', { url })
      for (let i = 0; i < 100; i++) {
        if (await run((sel) => !!document.querySelector(sel), readySelector).catch(() => false)) return
        await sleep(100)
      }
      throw new Error(`화면이 열리지 않았습니다: ${url}`)
    },
    /** 창 크기 (가로·세로 px) */
    setViewport: (width, height, mobile = false) =>
      send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile }),
    /** 지금 화면을 PNG 데이터로 */
    async screenshot() {
      const { data } = await send('Page.captureScreenshot', { format: 'png' })
      return Buffer.from(data, 'base64')
    },
    close: () => ws.close(),
  }
}
