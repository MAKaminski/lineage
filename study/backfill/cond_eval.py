"""Conditional task: among citations Semantic Scholar DID label, predict which intents. Same temporal split."""
import json, numpy as np, train_eval as te
from sklearn.feature_extraction.text import TfidfVectorizer
rows=[r for r in te.load() if sum(r['y'])>0 and r['published']<te.CUT]
tr=sorted([r for r in rows if r['published']<te.TEST_START],key=lambda r:r['published']); tst=[r for r in rows if r['published']>=te.TEST_START]
k=int(.8*len(tr)); fit,val=tr[:k],tr[k:]; Y=lambda rs:np.array([r['y'] for r in rs])
out={'n':{'train':len(tr),'test':len(tst)},'test_rates':Y(tst).mean(0).round(4).tolist()}
out['always_background']=te.metrics(np.tile([1,0,0],(len(tst),1)),Y(tst))
vec=TfidfVectorizer(ngram_range=(1,2),min_df=2,max_features=200000,sublinear_tf=True)
ms=te.fit_lr(vec.fit_transform([r['text'] for r in fit]),Y(fit)); th=te.thresholds(te.predict(ms,vec.transform([r['text'] for r in val])),Y(val))
ms=te.fit_lr(vec.fit_transform([r['text'] for r in tr]),Y(tr)); P=te.predict(ms,vec.transform([r['text'] for r in tst]))
out['tfidf_lr']=te.metrics((P>=th).astype(int),Y(tst))
# argmax-style single label (most S2 labels are single)
out['multi_label_share_test']=round(float((Y(tst).sum(1)>1).mean()),4)
json.dump(out,open('cond_eval.json','w'),indent=1)
for k in ['always_background','tfidf_lr']: print(k,{x:out[k][x] for x in ['macro_f1','micro_f1','background_f1','methodology_f1','result_f1','exact_match']})
print(out['n'],out['test_rates'],out['multi_label_share_test'])
