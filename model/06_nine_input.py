"""화면 입력 9개(나이,성별,수축기,이완기,맥박,호흡수,체온,산소포화도,의식)만으로 학습한 모델 + 입력 항목별 제거 시험 + 고위험 경고 기준 비교."""
import json
from ktas_core import *
from sklearn.model_selection import RepeatedStratifiedKFold, StratifiedKFold, cross_val_predict
from sklearn.metrics import roc_auc_score
df=load(); X=build_X(df); y=df.y.values; kt=df.KTAS_expert.values; R=redflags(df)
RFf=R.max(axis=1).values; RF9=R.drop(columns='고위험 흉통').max(axis=1).values   # 9개 입력 화면에는 흉통 규칙(주호소·통증·나이 조합)에 쓸 주호소가 없음
NINE=['Sex','Age','Mental','SBP','DBP','HR','RR','BT','Saturation','SI','MAP','PP']
V={'전체 26개 (현재 v0.1)':(list(X.columns),RFf),'도착 수단 제외':([c for c in X if not c.startswith('arr_')],RFf),'주호소 7종 제외':([c for c in X if not c.startswith('cc_')],RFf),
   '손상 여부 제외':([c for c in X if c!='Injury'],RFf),'통증(Pain, NRS) 제외':([c for c in X if c not in('Pain','NRS_pain')],RFf),'화면 9개 입력만 (12개 특성)':(NINE,RF9)}
def evaluate(cols,RF):
    A=[]
    for i,(tr,te) in enumerate(RepeatedStratifiedKFold(n_splits=5,n_repeats=3,random_state=42).split(X,y)):
        m=lr().fit(X.iloc[tr][cols],y[tr]); p=m.predict_proba(X.iloc[te][cols])[:,1]
        ptr=cross_val_predict(lr(),X.iloc[tr][cols],y[tr],cv=StratifiedKFold(5,shuffle=True,random_state=i),method='predict_proba')[:,1]
        a=p>=pick_t(y[tr],ptr,0.9); A.append((roc_auc_score(y[te],p),a[y[te]==1].mean(),(~a)[y[te]==0].mean()))
    A=np.array(A); P=np.zeros((len(df),5))
    for seed in [7,11,23]:
        for tr,te in StratifiedKFold(5,shuffle=True,random_state=seed).split(X,kt):
            imp=SimpleImputer(strategy='median').fit(X.iloc[tr][cols]); s=StandardScaler().fit(imp.transform(X.iloc[tr][cols]))
            P[te]+=probs(fit(s.transform(imp.transform(X.iloc[tr][cols])),kt[tr],5),s.transform(imp.transform(X.iloc[te][cols])),5)/3
    z=np.mean([cross_val_predict(lr(),X[cols],y,cv=StratifiedKFold(5,shuffle=True,random_state=s),method='decision_function') for s in [0,1,2]],axis=0)
    cal=LogisticRegression(C=1e6).fit(z.reshape(-1,1),y); pcal=expit(cal.coef_[0][0]*z+cal.intercept_[0])
    cum=np.cumsum(P,1); fl=np.where(df.Mental.values>=4,1,np.where(RF==1,2,5)); p0=P.argmax(1)+1; best=None
    for q in np.arange(0.6,0.05,-0.01):
        pp=np.minimum((cum>=q).argmax(1)+1,fl)
        if (pp>kt).mean()<=0.10: best=(q,(pp<kt).mean(),(pp==kt).mean()); break
    return dict(auroc=(A[:,0].mean(),A[:,0].std()),rec=A[:,1].mean(),spec=A[:,2].mean(),acc=(p0==kt).mean(),under=(p0>kt).mean(),over=(p0<kt).mean(),q10=best),P,pcal
out={};store={}
print('%-28s %-15s %-6s %-6s | 5단계 정확도 과소 과대 | 과소10%%일 때: q 과대 정확도'%('구성','AUROC','재현율','특이도'))
for k,(cols,RF) in V.items():
    r,P,pcal=evaluate(cols,RF); store[k]=(P,pcal); out[k]=r
    print(f'{k:28s} {r["auroc"][0]:.3f}±{r["auroc"][1]:.3f}  {r["rec"]:.3f}  {r["spec"]:.3f}  | {r["acc"]*100:5.1f}% {r["under"]*100:5.1f}% {r["over"]*100:5.1f}% | q={r["q10"][0]:.2f} {r["q10"][1]*100:5.1f}% {r["q10"][2]*100:5.1f}%',flush=True)
print('\n[고위험 경고 기준 비교] A=순서형 P(KTAS<=2) 기준, B=고위험 전용 모델 보정확률 p>=0.10 (교차검증 예측)')
for k in ['전체 26개 (현재 v0.1)','화면 9개 입력만 (12개 특성)']:
    P,pcal=store[k]; c2=P[:,:2].sum(1); B=pcal>=0.10
    print(f'{k}: 순서형 P(<=2) 평균 {c2.mean():.3f} (실제 고위험 비율 {y.mean():.3f})')
    for th in [0.30,0.20,0.15]:
        A=c2>=th; both=(A&B).sum(); print(f'  A: P(<=2)>={th:.2f} -> 경고 {A.mean()*100:4.1f}% 민감도 {A[y==1].mean():.3f} 특이도 {(~A)[y==0].mean():.3f} | B: p>=0.10 -> 경고 {B.mean()*100:4.1f}% 민감도 {B[y==1].mean():.3f} 특이도 {(~B)[y==0].mean():.3f} | 같은 결과 {(A==B).mean()*100:4.1f}% (A만 {(A&~B).sum()}명, B만 {(~A&B).sum()}명, 둘 다 {both}명)')
pkg,_=fit_package(X[NINE],y,kt,version='v0.1-9inputs'); json.dump(pkg,open(path('model_9inputs.json'),'w'),ensure_ascii=True,indent=1); print('\n저장 model_9inputs.json | 특성',pkg['features'],'| 경보 기준',pkg['threshold'])
json.dump({k:{kk:(list(map(float,vv)) if isinstance(vv,(tuple,list)) else float(vv)) for kk,vv in r.items()} for k,r in out.items()},open(path('results_ablation.json'),'w'),indent=1)
