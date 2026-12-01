/* triage predict.js : triage_model.json 계열(model_core / 9inputs / 11inputs / 12inputs)로 확률을 계산합니다. 브라우저와 Node 모두 동작.
 입력 예: {Sex:2, Age:72, Injury:1, Mental:1, NRS_pain:8, SBP:88, DBP:54, HR:118, RR:26, BT:36.8, Saturation:88, cc:['chest'], arrival:2}
  - 값이 없으면 null/생략 -> 학습 데이터 중앙값으로 채움(model.median), 채워진 항목은 imputed로 알려 줌
  - Sex 1=여 2=남(Kaggle 코드, 추정) | Injury 1=손상 아님 2=손상 | Mental 1=A 2=V 3=P 4=U | arrival 1=도보 2=119 구급차 3=자가용 4=그 외
  - cc: 'chest','dyspnea','neuro','abdomen','fever','trauma','bleed' 중 해당하는 것 전부(복수 가능). 없으면 []
 SI, MAP, PP는 함수가 SBP/DBP/HR로 계산합니다. 모델에 없는 입력 항목은 무시합니다. */
(function(root){
  const sig=t=>1/(1+Math.exp(-t)), has=v=>v!==undefined&&v!==null&&!Number.isNaN(v);
  const GROUP={'활력징후':['SBP','DBP','HR','RR','BT','Saturation','SI','MAP','PP'],'통증':['Pain','NRS_pain'],'의식':['Mental'],'주호소':['cc_chest','cc_dyspnea','cc_neuro','cc_abdomen','cc_fever','cc_trauma','cc_bleed'],'나이·성별':['Age','Sex'],'도착·손상':['Injury','arr_1','arr_2','arr_3','arr_4']};
  function features(i){
    const f={};['Sex','Age','Injury','Mental','NRS_pain','SBP','DBP','HR','RR','BT','Saturation'].forEach(k=>{if(has(i[k]))f[k]=+i[k]});
    if(has(i.NRS_pain))f.Pain=i.NRS_pain>0?1:0;
    if(i.HR&&i.SBP)f.SI=i.HR/i.SBP; if(i.SBP&&i.DBP)f.MAP=(i.SBP+2*i.DBP)/3; if(i.SBP&&i.DBP)f.PP=i.SBP-i.DBP;
    ['chest','dyspnea','neuro','abdomen','fever','trauma','bleed'].forEach(k=>{f['cc_'+k]=(i.cc||[]).includes(k)?1:0});
    if(has(i.arrival))[1,2,3,4].forEach(k=>{f['arr_'+k]=Math.min(+i.arrival,4)===k?1:0});
    return f;
  }
  function predict(model,input){
    const f=features(input),imputed=[],zs=model.features.map((n,j)=>{let v=f[n];if(!has(v)){v=model.median[j];imputed.push(n)}return(v-model.mean[j])/model.scale[j]});
    const z=model.intercept+zs.reduce((a,s,j)=>a+model.coef[j]*s,0),pHigh=sig(model.platt.a*z+model.platt.b);
    const xb=zs.reduce((a,s,j)=>a+model.ordinal.beta[j]*s,0),cum=model.ordinal.theta.map(t=>sig(t-xb)),c=[0,...cum,1],ktasProbs=[0,1,2,3,4].map(k=>c[k+1]-c[k]);
    const contrib=model.features.map((n,j)=>({name:n,value:has(f[n])?f[n]:model.median[j],imputed:!has(f[n]),logit:model.coef[j]*zs[j]})).sort((a,b)=>Math.abs(b.logit)-Math.abs(a.logit));
    const groups=Object.entries(GROUP).map(([g,l])=>({group:g,logit:contrib.filter(x=>l.includes(x.name)).reduce((a,x)=>a+x.logit,0)})).sort((a,b)=>Math.abs(b.logit)-Math.abs(a.logit));
    return{z,pHigh,alert:z>=model.threshold.z,ktasProbs,cum,contributions:contrib,groups,imputed};
  }
  /* 후보 범위: 긴급 쪽 끝 = 누적확률이 qc 이상이 되는 첫 단계(Red Flag 하한 floor 적용), 덜 긴급 쪽 끝 = qm 기준 */
  function range(cum,qc,qm,floor){const lv=q=>cum.findIndex(c=>c>=q)+1||5,kc=Math.min(lv(qc),floor||5),km=Math.max(lv(qm),kc);return[kc,km]}
  const api={features,predict,range};
  if(typeof module!=='undefined')module.exports=api;else root.TriagePredict=api;
})(globalThis);
/* [TriPle 추가] Vite·Node ES 모듈에서는 this가 undefined라 위 한 글자(this → globalThis)만 바꾸고,
   팀원 함수를 그대로 ES 모듈로 내보낸다. 계산 부분은 팀원 원본과 같다(참고/팀원코드/predict.js). */
export const { features, predict, range } = globalThis.TriagePredict;
