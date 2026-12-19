import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { cacheKey, hardSignals } from './audit-engine.mjs';

// Cache responses by URL and credential identity. Never store the token.
export async function auditGitHub(owner,name,ref='HEAD') {
  if(!/^[a-z0-9][a-z0-9-]{0,38}$/i.test(owner)||!/^[a-z0-9._-]{1,100}$/i.test(name)||['.','..'].includes(name)) throw Error('Invalid repository');
  const token=process.env.GITHUB_TOKEN || '';
  const base='https://api.github.com/repos/'+owner+'/'+name;
  const dir=join(process.cwd(),'.audit-cache',cacheKey(token || 'anonymous'));
  await mkdir(dir,{recursive:true});
  async function get(url) {
    if(!url.startsWith(base+'/') && url!==base) throw Error('Unexpected API URL');
    const file=join(dir,cacheKey(url)+'.json');
    let cached;
    try { cached=JSON.parse(await readFile(file,'utf8')); } catch {}
    const headers={Accept:'application/vnd.github+json','User-Agent':'Maintainer-Signal-Audit',
      ...(token?{Authorization:'Bearer '+token}:{}),...(cached?.etag?{'If-None-Match':cached.etag}:{})};
    const res=await fetch(url,{headers,signal:AbortSignal.timeout(20000)});
    if(res.status===304 && cached) return cached.data;
    if(!res.ok) throw Error('GitHub HTTP '+res.status);
    const data=await res.json();
    const etag=res.headers.get('etag');
    if(etag) await writeFile(file,JSON.stringify({etag,data}),{mode:0o600});
    return data;
  }
  const commit=await get(base+'/commits/'+encodeURIComponent(ref));
  const sha=commit.sha;
  if(!/^[a-f0-9]{40}$/.test(sha)) throw Error('Invalid commit SHA');
  const checked=new Date().toISOString();
  const treeUrl=base+'/git/trees/'+commit.commit.tree.sha+'?recursive=1';
  const tree=await get(treeUrl);
  const files=Object.fromEntries(tree.tree.filter(x=>x.type==='blob').map(x=>[x.path,'']));
  const api={treeUrl};
  // Live repository metadata can change independently of the pinned commit.
  try {
    const meta=await get(base);
    for(const [key,field] of [['stars','stargazers_count'],['forks','forks_count']])
      if(Number.isSafeInteger(meta[field])) api[key]={value:meta[field],url:base+'?view=metadata',field,live:true};
    // Evidence URL is the actual endpoint.
    for(const key of ['stars','forks']) if(api[key]) api[key].url=base;
    const branchUrl=base+'/branches/'+encodeURIComponent(meta.default_branch)+'/protection';
    try { await get(branchUrl); api.protection={value:true,url:branchUrl,field:'protection',live:true}; } catch {}
  } catch {}
  try {
    const url=base+'/releases?per_page=100';
    const releases=await get(url);
    if(releases.length<100) api.releases={value:releases.length,url,field:'length',live:true};
  } catch {}
  // Count commits in the 90 days ending at the pinned commit timestamp.
  try {
    const end=new Date(commit.commit.committer.date);
    const start=new Date(end.getTime()-90*86400000);
    const query='sha='+sha+'&since='+encodeURIComponent(start.toISOString())+'&until='+encodeURIComponent(end.toISOString())+'&per_page=100';
    let count=0, complete=false;
    for(let page=1;page<=10;page++){
      const rows=await get(base+'/commits?'+query+'&page='+page);
      count+=rows.length;
      if(rows.length<100){complete=true;break}
    }
    if(complete) api.commits={value:count,url:base+'/commits?'+query,field:'commit count over 90 days ending at pinned commit'};
  } catch {}
  try {
    const url=base+'/dependabot/alerts?state=open&per_page=100';
    const alerts=await get(url);
    if(alerts.length<100)api.dependencyHealth={value:alerts.length,url,field:'open Dependabot alerts',live:true};
  } catch {}
  // Response time means hours to the first maintainer comment on currently open items.
  // GitHub issue comments are mutable, so these observations require review.
  try {
    const url=base+'/issues?state=open&per_page=100&sort=created&direction=desc';
    const items=await get(url);
    if(items.length<100 && items.filter(x=>x.comments>0).length<=20) {
      const hours={issue:[],pr:[]}, sources={issue:[],pr:[]};
      let complete=true;
      for(const item of items.filter(x=>x.comments>0)) {
        const commentUrl=base+'/issues/'+item.number+'/comments?per_page=100';
        const comments=await get(commentUrl);
        const reply=comments.find(c=>c.user?.login!==item.user?.login &&
          ['OWNER','MEMBER','COLLABORATOR'].includes(c.author_association));
        if(!reply && comments.length===100) complete=false;
        if(reply) {
          const elapsed=(Date.parse(reply.created_at)-Date.parse(item.created_at))/3600000;
          if(Number.isFinite(elapsed)&&elapsed>=0) {
            const kind=item.pull_request?'pr':'issue';
            hours[kind].push(elapsed);
            sources[kind].push({url:commentUrl,field:'first maintainer comment created_at'});
          }
        }
      }
      if(complete) for(const kind of ['issue','pr']) {
        const values=hours[kind].sort((a,b)=>a-b), n=values.length;
        if(n) api[kind+'Response']={value:Math.round((values[Math.floor((n-1)/2)]+values[Math.floor(n/2)])/2*10)/10,
          url,field:'median hours to first maintainer comment on open '+kind+'s',live:true,
          evidence:[{url,field:'open items'},...sources[kind]]};
      }
    }
  } catch {}
  return {sha,checked,files,treeComplete:!tree.truncated,api};
}
