"""5단계(순서형) 모델: 결정 기준(q)별 과소/과대, 후보 범위, 간호사+AI 시뮬레이션. 교차검증 예측(seed 7,11,23 평균)."""
from ktas_core import *
from sklearn.model_selection import StratifiedKFold, cross_val_predict
df=load(); X=build_X(df); kt=df.KTAS_expert.values; rn=df.KTAS_RN.values; RF=redflags(df).max(axis=1).values; fl=rf_floor(df,RF)
P=np.zeros((len(df),5)); pb=np.zeros(len(df)); tb=np.zeros(len(df)); yb=(kt<=2).astype(int)
for seed in [7,11,23]:
    for i,(tr,te) in enumerate(StratifiedKFold(5,shuffle=True,random_state=seed).split(X,kt)):
        imp=SimpleImputer(strategy='median').fit(X.iloc[tr]); s=StandardScaler().fit(imp.transform(X.iloc[tr]))
        P[te]+=probs(fit(s.transform(imp.transform(X.iloc[tr])),kt[tr],5),s.transform(imp.transform(X.iloc[te])),5)/3
        m=lr().fit(X.iloc[tr],yb[tr]); ptr=cross_val_predict(lr(),X.iloc[tr],yb[tr],cv=StratifiedKFold(5,shuffle=True,random_state=i),method='predict_proba')[:,1]
        pb[te]+=m.predict_proba(X.iloc[te])[:,1]/3; tb[te]+=pick_t(yb[tr],ptr,0.9)/3
cum=np.cumsum(P,1); lvl=lambda q:(cum>=q).argmax(1)+1
def row(n,p,x=''): print(f'{n:34s} 과소 {(p>kt).mean()*100:5.1f}% 과대 {(p<kt).mean()*100:5.1f}% 정확도 {(p==kt).mean()*100:5.1f}% ±1 {(abs(p-kt)<=1).mean()*100:5.1f}% {x}')
print('[A] 정의: 과소=예측이 정답보다 덜 긴급(번호가 큼), 과대=더 긴급, 정답=KTAS_expert'); row('간호사(KTAS_RN)',rn); row('AI argmax',P.argmax(1)+1)
print('\n[B] 결정 기준 q: 누적확률 P(KTAS<=k)가 q 이상이 되는 첫 단계. q가 작을수록 긴급 쪽')
for q in [0.5,0.4,0.33,0.25]: row(f'q={q}',lvl(q)); 
for q in [0.4,0.33,0.25]: row(f'q={q} + Red Flag 하한',np.minimum(lvl(q),fl))
print('\n[C] 후보 범위: [긴급 쪽 q_c, 덜 긴급 쪽 q_m] (과소=정답이 범위보다 더 긴급, 과대=범위보다 덜 긴급)')
for qc,qm in [(0.5,0.5),(0.33,0.5),(0.33,0.7),(0.25,0.6),(0.2,0.7)]:
    kc=np.minimum(lvl(qc),fl); km=np.maximum(lvl(qm),kc); print(f'  q_c={qc} q_m={qm}: 과소 {(kt<kc).mean()*100:4.1f}% 과대 {(kt>km).mean()*100:4.1f}% 정답 포함 {((kt>=kc)&(kt<=km)).mean()*100:4.1f}% 평균 후보 수 {(km-kc+1).mean():.2f}')
cs=(P>=0.2); cs[np.arange(len(df)),P.argmax(1)]=True; print(f'  [확률 20% 이상 단계 모두 + 최빈 단계] 정답 포함 {cs[np.arange(len(df)),kt-1].mean()*100:.1f}% 평균 후보 수 {cs.sum(1).mean():.2f}')
print('\n[D] 간호사+AI: 간호사가 AI의 더 긴급한 제안(Red Flag 하한 적용)을 모두 따른다고 가정. 경고=AI 단계가 간호사 판정보다 더 긴급')
row('간호사 혼자',rn)
for q in [0.5,0.4,0.33,0.25]:
    k=np.minimum(lvl(q),fl); al=k<rn; f=np.minimum(rn,k); cau=((rn>kt)&al&(k<=kt)).sum()/(rn>kt).sum(); row(f'간호사+AI q={q}',f,f'| 경고 {al.mean()*100:4.1f}% 간호사 과소분류 중 바로잡음 {cau*100:4.1f}%')
a=pb>=tb; f=np.where(a,np.minimum(rn,2),rn); hi=kt<=2; row('간호사+고위험 경고(p>=임계값)만',f,f'| 경고 {a.mean()*100:.1f}%')
print(f'  실제 고위험 중 간호사가 3단계 이하로 과소분류 {(rn[hi]>2).mean()*100:.1f}% -> 경고 적용 후 {(f[hi]>2).mean()*100:.1f}%')
