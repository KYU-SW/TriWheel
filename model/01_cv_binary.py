"""고위험(KTAS 1~2) 선별: 로지스틱 vs 부스팅, Red Flag 단독/결합. 5겹 층화 교차검증 3회 반복(seed 42), fold 평균."""
import json
from ktas_core import *
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.model_selection import RepeatedStratifiedKFold, StratifiedKFold, cross_val_predict
from sklearn.metrics import roc_auc_score, average_precision_score, brier_score_loss
df=load(); X=build_X(df); y=df.y.values; RF=redflags(df).max(axis=1).values
def gb(): return make_pipeline(SimpleImputer(strategy='median'),__import__('sklearn.ensemble',fromlist=['x']).HistGradientBoostingClassifier(max_depth=3,learning_rate=0.05,max_iter=150,l2_regularization=1.0,class_weight='balanced',random_state=0))
res={}
for name,mk in [('lr',lr),('gb',gb)]:
    rows=[]
    for i,(tr,te) in enumerate(RepeatedStratifiedKFold(n_splits=5,n_repeats=3,random_state=42).split(X,y)):
        m=mk().fit(X.iloc[tr],y[tr])
        ptr=cross_val_predict(mk(),X.iloc[tr],y[tr],cv=StratifiedKFold(5,shuffle=True,random_state=i),method='predict_proba')[:,1]
        t=pick_t(y[tr],ptr,0.90); p=m.predict_proba(X.iloc[te])[:,1]; yt=y[te]; rf=RF[te]
        a=metrics(yt,(p>=t).astype(int)); b=metrics(yt,((p>=t)|(rf==1)).astype(int)); c=metrics(yt,rf)
        rows.append(dict(auroc=roc_auc_score(yt,p),auprc=average_precision_score(yt,p),brier=brier_score_loss(yt,p),m_sens=a['sens'],m_spec=a['spec'],m_ppv=a['ppv'],c_sens=b['sens'],c_spec=b['spec'],c_ppv=b['ppv'],r_sens=c['sens'],r_spec=c['spec'],r_ppv=c['ppv']))
    d=pd.DataFrame(rows); res[name]=d; print(name); print(d.agg(['mean','std']).round(3).T)
json.dump({k:{c:[round(float(v[c].mean()),4),round(float(v[c].std()),4)] for c in v} for k,v in res.items()},open(path('results_cv.json'),'w'),indent=1)
