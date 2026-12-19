import { createHash } from 'node:crypto';

export const ids = ['readme','license','contributing','ci','commits','stars','forks','releases','branch-protection','dependency-manifest','dependency-health','issue-response','pr-response','readme-clarity','maintainer-friendliness','issue-quality','docs-tone'];
const soft = new Set(ids.slice(-4));
const shaPattern = /^[a-f0-9]{40}$/;
const statuses = ['verified','needs_review','unknown'];
const exactKeys = ['signal_id','value','confidence','method','evidence','repo_commit_sha','checked_at','status'];
export function validateRecord(r) {
  if (!r || typeof r !== 'object' || Object.keys(r).length !== exactKeys.length ||
      !exactKeys.every(k=>Object.hasOwn(r,k)) || !ids.includes(r.signal_id) ||
      !['rule','ai','hybrid'].includes(r.method) || !statuses.includes(r.status) ||
      typeof r.confidence !== 'number' || !Number.isFinite(r.confidence) || r.confidence<0 || r.confidence>1 ||
      !shaPattern.test(r.repo_commit_sha) || typeof r.checked_at !== 'string' || !Number.isFinite(Date.parse(r.checked_at)) ||
      !Array.isArray(r.evidence) || !r.evidence.every(e=>e && typeof e==='object' &&
        Object.keys(e).length===2 && ((typeof e.path==='string' && e.path.length>0 && Number.isSafeInteger(e.line) && e.line>0) ||
        (typeof e.url==='string' && /^https:\/\/api\.github\.com\/repos\//.test(e.url) && typeof e.field==='string' && e.field.length>0))) ||
      (r.status==='verified' && (!r.evidence.length || r.value===null)) ||
      (!soft.has(r.signal_id) && r.method!=='rule') ||
      !(r.value===null || ['number','boolean','string'].includes(typeof r.value)) ||
      (typeof r.value==='number' && !Number.isFinite(r.value))) throw Error('Invalid signal record');
  return r;
}
export function record(id,value,sha,checked,evidence=[],status='verified',method='rule',confidence=1) {
  return validateRecord({signal_id:id,value,confidence:status==='unknown'?0:confidence,method,evidence,repo_commit_sha:sha,checked_at:checked,status});
}
export function assessSoft(id,claim,context) {
  // Evidence must resolve to a line in the pinned tree, with an exact quote.
  const e=claim?.evidence;
  const valid=soft.has(id) && claim && typeof claim.value==='string' && claim.value.length>0 &&
    Object.keys(claim).length===2 && Array.isArray(e) && e.length>0 &&
    e.every(x=>x && typeof x.path==='string' && Number.isSafeInteger(x.line) && x.line>0 &&
      typeof x.quote==='string' && x.quote.trim().length>0 &&
      context.files[x.path]?.split(/\r?\n/)[x.line-1]===x.quote);
  // A matching quote proves provenance, not semantic correctness. Human review remains necessary.
  return valid ? record(id,claim.value,context.sha,context.checked,e.map(({path,line})=>({path,line})),'needs_review','ai',0.5)
    : record(id,null,context.sha,context.checked,[],'unknown','rule',0);
}
export function hardSignals(data) {
  const {sha,checked,files,treeComplete,api}=data;
  const out=[];
  const find=(id,pattern)=>{
    const path=Object.keys(files).sort().find(p=>pattern.test(p));
    out.push(path?record(id,true,sha,checked,[{url:api.treeUrl,field:'tree[].path = '+path}]):record(id,treeComplete?false:null,sha,checked,
      treeComplete?[{url:api.treeUrl,field:'tree'}]:[],treeComplete?'verified':'unknown'));
  };
  find('readme',/^readme(?:\.[^/]+)?$/i);
  find('license',/^(?:license|licence|copying)(?:\.[^/]+)?$/i);
  find('contributing',/^(?:\.github\/)?contributing(?:\.[^/]+)?$/i);
  find('ci',/^\.github\/workflows\/[^/]+\.ya?ml$/i);
  find('dependency-manifest',/^(?:package\.json|pyproject\.toml|requirements\.txt|Cargo\.toml|go\.mod|pom\.xml)$/i);
  for(const [id,key] of [['commits','commits'],['stars','stars'],['forks','forks'],['releases','releases'],['branch-protection','protection'],['dependency-health','dependencyHealth'],['issue-response','issueResponse'],['pr-response','prResponse']]){
    const item=api[key];
    out.push(item && item.value!==null ? record(id,item.value,sha,checked,item.evidence??[{url:item.url,field:item.field}],
      item.live?'needs_review':'verified') : record(id,null,sha,checked,[],'unknown', 'rule',0));
  }
  for(const id of soft)out.push(record(id,null,sha,checked,[],'unknown','rule',0));
  return out.sort((a,b)=>ids.indexOf(a.signal_id)-ids.indexOf(b.signal_id));
}
export function cacheKey(value) { return createHash('sha256').update(value).digest('hex'); }
