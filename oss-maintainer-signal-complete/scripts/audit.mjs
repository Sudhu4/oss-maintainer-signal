import { auditGitHub } from './audit-github.mjs';
import { hardSignals } from './audit-engine.mjs';
const [repo,ref]=process.argv.slice(2);
try {
  const parts=repo?.split('/')??[];
  if(parts.length!==2)throw Error('Usage: node scripts/audit.mjs owner/repo [commit-sha]');
  const data=await auditGitHub(parts[0],parts[1],ref??'HEAD');
  console.log(JSON.stringify({repo,repo_commit_sha:data.sha,signals:hardSignals(data)},null,2));
} catch(e) {
  console.error(JSON.stringify({result:'FAIL',error:e.message}));
  process.exitCode=1;
}
