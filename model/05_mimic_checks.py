"""미국 응급실 표본(MIMIC-IV-ED 데모, ESI)에서의 확인: (1) 외부 확인 (2) 경고와 입원 (3) 응급 진단 포착 (4) 항응고제·약물 기록 시각.
필요 파일(같은 폴더): triage.csv, edstays.csv, diagnosis.csv, medrecon.csv"""
from ktas_core import *
from scipy.stats import fisher_exact
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import StratifiedKFold, cross_val_predict
t=pd.read_csv(path('triage.csv')); e=pd.read_csv(path('edstays.csv')); d=pd.read_csv(path('diagnosis.csv')); m=pd.read_csv(path('medrecon.csv'))
t['temp_c']=np.where(t.temperature>=45,(t.temperature-32)/1.8,t.temperature)      # 45 이상이면 화씨로 보고 섭씨로 변환
t.loc[t.dbp>300,'dbp']=np.nan; t['pain']=pd.to_numeric(t.pain,errors='coerce'); t.loc[t.pain>10,'pain']=np.nan   # 문자('unable' 등)와 10 초과는 결측
t=pd.concat([t,cc_flags(t.chiefcomplaint)],axis=1); t=t[t.acuity.notna()].copy().reset_index(drop=True)
t=t.merge(e[['stay_id','intime','disposition']],on='stay_id',how='left'); t['hi']=(t.acuity<=2).astype(int); t['adm']=(t.disposition=='ADMITTED').astype(int); t['SI']=t.heartrate/t.sbp   # ESI 1~2 = 고위험
rf=((t.o2sat<90)|(t.resprate>30)|(t.resprate<10)|(t.sbp<90)|(t.SI>=1)|(t.heartrate>130)|(t.heartrate<40)|(t.temp_c>=40)|(t.temp_c<35)|((t.cc_chest==1)&((t.pain>=7)|(t.sbp<100)))).astype(int)   # 의식·나이 없음 -> 해당 규칙 제외
df=load(); X=build_X(df); common=['SBP','DBP','HR','RR','BT','Saturation','NRS_pain','SI','MAP','PP']+CC; yk=df.y.values
Xt=pd.DataFrame({'SBP':t.sbp,'DBP':t.dbp,'HR':t.heartrate,'RR':t.resprate,'BT':t.temp_c,'Saturation':t.o2sat,'NRS_pain':t.pain,'SI':t.SI,'MAP':(t.sbp+2*t.dbp)/3,'PP':t.sbp-t.dbp})
for c in CC: Xt[c]=t[c].values
mdl=lr().fit(X[common],yk); t['score']=mdl.predict_proba(Xt[common])[:,1]
th=pick_t(yk,cross_val_predict(lr(),X[common],yk,cv=StratifiedKFold(5,shuffle=True,random_state=0),method='predict_proba')[:,1],0.9); t['rf']=rf; t['ma']=(t.score>=th).astype(int)
print(f'[1] 외부 확인: 분석 {len(t)}건(환자 {t.subject_id.nunique()}명), ESI 1~2 {t.hi.mean()*100:.1f}% | 한국 데이터로 학습(공통 변수 {len(common)}개), 임계값 {th:.3f}')
us=t.subject_id.unique(); ix={u:np.where(t.subject_id.values==u)[0] for u in us}; rg=np.random.default_rng(0); bs=[]
for _ in range(500):
    i=np.concatenate([ix[u] for u in rg.choice(us,len(us))]); bs.append(roc_auc_score(t.hi.values[i],t.score.values[i]))
a=t.ma==1; print(f'    AUROC {roc_auc_score(t.hi,t.score):.3f} (환자 단위 부트스트랩 95% {np.percentile(bs,2.5):.3f}~{np.percentile(bs,97.5):.3f}) | 임계값 적용 재현율 {a[t.hi==1].mean():.3f} 특이도 {(~a)[t.hi==0].mean():.3f}')
print(f'    Red Flag 단독: 경고 {int(t.rf.sum())}건, 재현율 {t.rf[t.hi==1].mean():.3f} 특이도 {(1-t.rf[t.hi==0]).mean():.3f} 양성예측도 {t.hi[t.rf==1].mean():.3f}')
print('[2] 입원율: ESI 단계별',{int(k):f'{v*100:.0f}%' for k,v in t.groupby('acuity').adm.mean().items()},'| 모델 경보군 %.1f%% vs 비경보군 %.1f%% | Red Flag 경보군 %.1f%% vs %.1f%%'%(t.adm[a].mean()*100,t.adm[~a].mean()*100,t.adm[t.rf==1].mean()*100,t.adm[t.rf==0].mean()*100),'| 모델 점수 AUROC(입원) %.3f, ESI %.3f'%(roc_auc_score(t.adm,t.score),roc_auc_score(t.adm,-t.acuity)))
# (3) 응급 진단 분류: ICD 코드 접두사 또는 진단명 키워드. 임상 확인 필요
CAT={'급성 관상동맥 증후군':dict(i10=['I21','I22','I24'],i9=['410','4111'],kw=['myocardial infarction','unstable angina','nstemi','stemi']),
 '뇌졸중·뇌출혈':dict(i10=['I60','I61','I62','I63','I64'],i9=['430','431','432','433','434','436'],kw=['stroke','cerebral infarct','intracerebral','subarachnoid','subdural hemorrhage','cerebral hemorrhage']),
 '패혈증·쇼크':dict(i10=['A41','R652','R57','T811'],i9=['038','99591','99592','7855'],kw=['sepsis','septic','shock']),'폐색전증':dict(i10=['I26'],i9=['4151'],kw=['pulmonary embol']),
 '호흡부전':dict(i10=['J96'],i9=['51881','51882','51884'],kw=['respiratory failure']),
 '위장관 출혈':dict(i10=['K920','K921','K922','K250','K254','K256','K260','K264','K266','K270','K274','K276'],i9=['578'],kw=['gastrointestinal hemorrhage','hematemesis','melena','gi bleed']),
 '대동맥 박리·파열':dict(i10=['I71'],i9=['441'],kw=['aortic dissection','aortic aneurysm']),'심정지·치명 부정맥':dict(i10=['I46','I472','I490'],i9=['4275'],kw=['cardiac arrest','ventricular fibrillation','ventricular tachycardia']),
 '당뇨병성 케톤산증':dict(i10=['E101','E111','E131'],i9=['2501'],kw=['ketoacidosis'])}
d['code']=d.icd_code.astype(str).str.strip().str.upper(); d['title']=d.icd_title.astype(str).str.lower()
d['cat']=d.apply(lambda r:[k for k,v in CAT.items() if any(r.code.startswith(p) for p in (v['i10'] if r.icd_version==10 else v['i9'])) or any(w in r.title for w in v['kw'])],axis=1)
cs=d[d.cat.str.len()>0].groupby('stay_id').size(); tt=t[t.stay_id.isin(d.stay_id)].copy(); tt['crit']=tt.stay_id.isin(cs.index).astype(int); C=tt[tt.crit==1]
print(f'[3] 응급 진단: 진단 기록 있는 {len(tt)}건 중 {len(C)}건 | 포착 Red Flag {int(C.rf.sum())}, 모델 {int(C.ma.sum())}, 둘 중 하나 {int(((C.rf==1)|(C.ma==1)).sum())}, ESI 1~2 {int(C.hi.sum())} | 비응급 경보율: 모델 {tt[tt.crit==0].ma.mean()*100:.0f}% ESI {tt[tt.crit==0].hi.mean()*100:.0f}%')
# (4) 항응고제: 약물명(소문자)에 포함된 이름. 항응고제=와파린·DOAC·헤파린 계열, 항혈소판제=아스피린·클로피도그렐 등
n=m.name.str.lower(); ac=n.str.contains(r'warfarin|coumadin|jantoven|apixaban|eliquis|rivaroxaban|xarelto|dabigatran|pradaxa|edoxaban|enoxaparin|lovenox|heparin'); ap=n.str.contains(r'clopidogrel|plavix|prasugrel|effient|ticagrelor|aspirin')
st=pd.DataFrame({'ac':ac.groupby(m.stay_id).max(),'ap':ap.groupby(m.stay_id).max()}); t=t.join(st,on='stay_id'); t['med']=t.stay_id.isin(m.stay_id).astype(int); t[['ac','ap']]=t[['ac','ap']].fillna(False).astype(int); Rm=t[t.med==1]
print(f'[4] 약물 기록 있는 방문 {len(Rm)}/{len(t)} | 항응고제 {int(Rm.ac.sum())}/{len(Rm)} ({Rm.ac.mean()*100:.1f}%) | 항혈소판제 {int(Rm.ap.sum())}/{len(Rm)} ({Rm.ap.mean()*100:.1f}%) | 고위험 vs 그 외 항응고제 {Rm[Rm.hi==1].ac.mean()*100:.1f}% vs {Rm[Rm.hi==0].ac.mean()*100:.1f}% (Fisher p={fisher_exact([[Rm[Rm.hi==1].ac.sum(),(Rm.hi==1).sum()-Rm[Rm.hi==1].ac.sum()],[Rm[Rm.hi==0].ac.sum(),(Rm.hi==0).sum()-Rm[Rm.hi==0].ac.sum()]])[1]:.2f})')
mm=m.merge(e[['stay_id','intime']],on='stay_id'); mm['lag']=(pd.to_datetime(mm.charttime)-pd.to_datetime(mm.intime)).dt.total_seconds()/60; lag=mm.groupby('stay_id').lag.min()
print(f'    약물 기록 시각(입실 후 첫 기록, 분): 중앙값 {lag.median():.0f}, 25~75% {lag.quantile(.25):.0f}~{lag.quantile(.75):.0f}, 30분 이내 {(lag<=30).mean()*100:.0f}%, 60분 이내 {(lag<=60).mean()*100:.0f}%')
