"""화면 입력 구성별 성능: (가) 26개 모델에 빈 값을 중앙값으로 채워 쓰기, (나) 9개 + 주호소/도착 수단 추가 후 재학습. 고위험 선별, 5겹x3회 fold 평균."""
from ktas_core import *
from sklearn.model_selection import RepeatedStratifiedKFold, StratifiedKFold, cross_val_predict
from sklearn.metrics import roc_auc_score
df=load(); X=build_X(df); y=df.y.values
NINE=['Sex','Age','Mental','SBP','DBP','HR','RR','BT','Saturation','SI','MAP','PP']; ARR=[c for c in X if c.startswith('arr_')]
def run(name,fit_cols,test_cols=None):
    A=[]
    for i,(tr,te) in enumerate(RepeatedStratifiedKFold(n_splits=5,n_repeats=3,random_state=42).split(X,y)):
        m=lr().fit(X.iloc[tr][fit_cols],y[tr]); Xte=X.iloc[te][fit_cols].copy()
        if test_cols is not None:      # 화면에 없는 입력은 학습 데이터의 중앙값으로 채움
            for c in fit_cols:
                if c not in test_cols: Xte[c]=X.iloc[tr][c].median()
        p=m.predict_proba(Xte)[:,1]
        ptr=cross_val_predict(lr(),X.iloc[tr][fit_cols],y[tr],cv=StratifiedKFold(5,shuffle=True,random_state=i),method='predict_proba')[:,1]
        a=p>=pick_t(y[tr],ptr,0.9); A.append((roc_auc_score(y[te],p),a[y[te]==1].mean(),(~a)[y[te]==0].mean()))
    A=np.array(A); print(f'{name:46s} AUROC {A[:,0].mean():.3f}±{A[:,0].std():.3f}  재현율 {A[:,1].mean():.3f}  특이도 {A[:,2].mean():.3f}',flush=True)
run('26개 모델 + 화면 9개만 입력(나머지 중앙값)',list(X.columns),NINE)
run('26개 모델 + 9개 + 도착 수단(나머지 중앙값)',list(X.columns),NINE+ARR)
run('26개 모델 + 9개 + 주호소(나머지 중앙값)',list(X.columns),NINE+CC)
run('9개 입력만 재학습',NINE)
run('9개 + 도착 수단 재학습',NINE+ARR)
run('9개 + 주호소 재학습',NINE+CC)
run('9개 + 주호소 + 도착 수단 재학습',NINE+CC+ARR)
run('9개 + 주호소 + 도착 수단 + 통증 재학습',NINE+CC+ARR+['Pain','NRS_pain'])
run('전체 26개',list(X.columns))
