"""KTAS 프로젝트 공통 코드: 전처리, Red Flag, 고위험 모델, 순서형(5단계) 모델.
data.csv(Kaggle 국내 응급실 KTAS 데이터)를 이 파일과 같은 폴더에 두세요."""
import os, warnings, numpy as np, pandas as pd
warnings.filterwarnings('ignore')
from scipy.optimize import minimize
from scipy.special import expit
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
HERE=os.path.dirname(os.path.abspath(__file__))
def path(f): return os.path.join(HERE,f)
# 주호소 7종: 소문자로 바꾼 Chief_complain에 정규식이 들어 있으면 1 (여러 개 동시 해당 가능, 모두 없으면 전부 0)
GROUPS={'chest':r'chest|ant\.? ?cp|precordial|angina','dyspnea':r'dyspn|sob|breath|respiratory|cough|wheez',
 'neuro':r'dysarth|paraly|weakness.*(rt|lt|left|right)|hemipar|facial palsy|numb|seiz|convuls|mental|conscious|stupor|drows|aphasia|stroke|ams|syncope|dizz|vertigo|headache',
 'abdomen':r'abd|epigastric|flank|ruq|rlq|llq|luq|nausea|vomit|diarr|melena|hemat|hematochezia|constip','fever':r'fever|chill',
 'trauma':r'wound|injur|fall|fracture|laceration|contusion|bleeding.*head|burn|trauma|bite|cut','bleed':r'bleed|hemorr|epistaxis'}
def cc_flags(series):
    cc=series.astype(str).str.lower()
    return pd.DataFrame({'cc_'+k:cc.str.contains(p,regex=True).astype(int) for k,p in GROUPS.items()})
def load():
    df=pd.read_csv(path('data.csv'),sep=';',encoding='latin1'); df.columns=[c.strip().strip(',') for c in df.columns]
    for c in ['NRS_pain','SBP','DBP','HR','RR','BT','Saturation']:            # '??', '#BO?' 같은 문자는 결측, '36.'는 36으로
        df[c]=pd.to_numeric(df[c].astype(str).str.strip().str.rstrip('.'),errors='coerce')
    df.loc[df.Pain==0,'NRS_pain']=0                                           # 통증 없음이면 NRS는 0
    df['y']=df.KTAS_expert.isin([1,2]).astype(int)                            # 고위험 = 전문가 KTAS 1~2
    for k,v in cc_flags(df.Chief_complain).items(): df[k]=v
    df['SI']=df.HR/df.SBP; df['MAP']=(df.SBP+2*df.DBP)/3; df['PP']=df.SBP-df.DBP
    return df
RULES=['의식 저하','저산소증','호흡 이상','저혈압·쇼크','빈맥·서맥','고열·저체온','고위험 흉통']
def redflags(df):   # 임계값은 설계 예시(KTAS 지침서 대조 전)
    R=pd.DataFrame(index=df.index)
    R['의식 저하']=(df.Mental>=3); R['저산소증']=(df.Saturation<90); R['호흡 이상']=(df.RR>30)|(df.RR<10)
    R['저혈압·쇼크']=(df.SBP<90)|(df.SI>=1.0); R['빈맥·서맥']=(df.HR>130)|(df.HR<40); R['고열·저체온']=(df.BT>=40)|(df.BT<35)
    R['고위험 흉통']=(df.cc_chest==1)&((df.Age>=65)|(df.NRS_pain>=7)|(df.SBP<100))
    return R.fillna(False).astype(int)
def metrics(y,p):
    y=np.asarray(y);p=np.asarray(p).astype(int); tp=((p==1)&(y==1)).sum();fn=((p==0)&(y==1)).sum();fp=((p==1)&(y==0)).sum();tn=((p==0)&(y==0)).sum()
    return dict(sens=tp/(tp+fn),spec=tn/(tn+fp),ppv=tp/max(tp+fp,1),flag=int(tp+fp),tp=int(tp))
BASE=['Sex','Age','Injury','Mental','Pain','NRS_pain','SBP','DBP','HR','RR','BT','Saturation','SI','MAP','PP']
CC=['cc_'+k for k in GROUPS]
def build_X(df):    # 모델 입력 26개 (순서가 triage_model.json의 features와 같음). 도착 수단 5~7은 4로 합침
    ar=pd.get_dummies(df['Arrival mode'].clip(upper=4),prefix='arr').astype(int)
    return pd.concat([df[BASE],df[CC],ar],axis=1)
def lr(C=0.5): return make_pipeline(SimpleImputer(strategy='median'),StandardScaler(),LogisticRegression(C=C,class_weight='balanced',max_iter=2000))
def pick_t(ytr,ptr,target=0.90):   # 재현율이 target 이상이 되는 가장 높은 임계값
    for t in np.unique(ptr)[::-1]:
        if ((ptr>=t)&(ytr==1)).sum()/ytr.sum()>=target: return t
    return np.unique(ptr)[0]
# ---- 순서형(누적 로짓) 모델: P(Y<=k)=sigmoid(theta_k - beta.x), k=1..K-1
def probs(w,Z,K):
    d=Z.shape[1]; b=w[:d]; th=np.cumsum(np.r_[w[d],np.exp(w[d+1:d+K-1])])
    c=expit(th[None,:]-(Z@b)[:,None]); c=np.c_[np.zeros(len(Z)),c,np.ones(len(Z))]; return np.clip(np.diff(c,axis=1),1e-9,1)
def fit(Z,y,K,lam=0.02):
    d=Z.shape[1]; w0=np.r_[np.zeros(d),-1,np.zeros(K-2)]
    f=lambda w: -np.log(probs(w,Z,K)[np.arange(len(y)),y-1]).mean()+lam*np.sum(w[:d]**2)
    return minimize(f,w0,method='L-BFGS-B',options={'maxiter':300}).x
def thetas(w,d,K=5): return np.cumsum(np.r_[w[d],np.exp(w[d+1:d+K-1])])
def rf_floor(df,RF): return np.where(df.Mental.values>=4,1,np.where(RF==1,2,5))   # 의식 무반응이면 1단계, Red Flag면 2단계 이상
# ---- 최종 모델 패키지(웹/화면에 넣는 값): 특성 부분집합도 같은 방식으로 만들 수 있음
def fit_package(X,y,ktas,version='v0.1',target_recall=0.90):
    from sklearn.model_selection import StratifiedKFold, cross_val_predict
    m=lr().fit(X,y); imp,sc,clf=m.steps[0][1],m.steps[1][1],m.steps[2][1]
    z=np.mean([cross_val_predict(lr(),X,y,cv=StratifiedKFold(5,shuffle=True,random_state=s),method='decision_function') for s in [0,1,2]],axis=0)
    p=expit(z); cal=LogisticRegression(C=1e6).fit(z.reshape(-1,1),y); a,b=float(cal.coef_[0][0]),float(cal.intercept_[0])
    t=pick_t(y,p,target_recall); zt=float(np.log(t/(1-t)))
    Z=sc.transform(imp.transform(X)); w=fit(Z,ktas,5); d=Z.shape[1]
    pkg=dict(meta=dict(n=int(len(y)),n_high=int(y.sum()),prevalence=round(float(y.mean()),3),version=version),features=list(X.columns),
      median=imp.statistics_.tolist(),mean=sc.mean_.tolist(),scale=sc.scale_.tolist(),coef=clf.coef_[0].tolist(),intercept=float(clf.intercept_[0]),
      platt=dict(a=a,b=b),threshold=dict(z=zt,p_cal=round(float(expit(a*zt+b)),3),target_recall=target_recall),
      ordinal=dict(beta=w[:d].tolist(),theta=thetas(w,d).tolist()))
    return pkg,(imp,sc,m,w)
