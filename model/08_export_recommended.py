"""권장 입력 구성 모델: 11개(9+주호소+도착 수단), 12개(+통증). 5단계 지표를 평가하고 JSON으로 저장."""
import json
from ktas_core import *
from sklearn.model_selection import StratifiedKFold
df=load(); X=build_X(df); y=df.y.values; kt=df.KTAS_expert.values; R=redflags(df); RF=R.max(axis=1).values; fl=rf_floor(df,RF)
NINE=['Sex','Age','Mental','SBP','DBP','HR','RR','BT','Saturation','SI','MAP','PP']; ARR=[c for c in X if c.startswith('arr_')]
S={'model_11inputs':NINE+CC+ARR,'model_12inputs':NINE+CC+ARR+['Pain','NRS_pain']}
for name,cols in S.items():
    P=np.zeros((len(df),5))
    for seed in [7,11,23]:
        for tr,te in StratifiedKFold(5,shuffle=True,random_state=seed).split(X,kt):
            imp=SimpleImputer(strategy='median').fit(X.iloc[tr][cols]); s=StandardScaler().fit(imp.transform(X.iloc[tr][cols]))
            P[te]+=probs(fit(s.transform(imp.transform(X.iloc[tr][cols])),kt[tr],5),s.transform(imp.transform(X.iloc[te][cols])),5)/3
    p0=P.argmax(1)+1; cum=np.cumsum(P,1)
    for q in np.arange(0.6,0.05,-0.01):
        pp=np.minimum((cum>=q).argmax(1)+1,fl)
        if (pp>kt).mean()<=0.10: break
    print(f'{name}: 5단계 정확도 {(p0==kt).mean()*100:.1f}% 과소 {(p0>kt).mean()*100:.1f}% 과대 {(p0<kt).mean()*100:.1f}% ±1단계 {(abs(p0-kt)<=1).mean()*100:.1f}% | 과소10%일 때 q={q:.2f} 과대 {(pp<kt).mean()*100:.1f}% 정확도 {(pp==kt).mean()*100:.1f}%',flush=True)
    pkg,_=fit_package(X[cols],y,kt,version='v0.1-'+name.split('_')[1]); json.dump(pkg,open(path(name+'.json'),'w'),ensure_ascii=True,indent=1)
    print('   저장',name+'.json','| 특성 수',len(cols),'| 경보 기준',pkg['threshold'])
