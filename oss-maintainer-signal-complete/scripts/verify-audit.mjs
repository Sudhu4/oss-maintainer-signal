import { strict as assert } from 'node:assert';
import { hardSignals, validateRecord, assessSoft } from './audit-engine.mjs';
import { fixtures } from './audit-fixtures.mjs';

let passed=0, failed=0, records=0, valid=0, supported=0, evidenceTotal=0, hardChecks=0, hardMatches=0, unsupported=0;
function check(fn) { try { fn(); passed++; } catch(e) { failed++; console.error(e.message); } }
const sha='a'.repeat(40), checked='2026-01-01T00:00:00Z';
for(const [paths,expected] of fixtures) {
  const data={sha,checked,files:Object.fromEntries(paths.map(p=>[p,''])),treeComplete:true,
    api:{treeUrl:'https://api.github.com/repos/test/repo/git/trees/'+'b'.repeat(40)+'?recursive=1'}};
  const result=hardSignals(data);
  check(()=>assert.deepEqual(result,hardSignals(data)));
  const ids=['readme','license','contributing','ci','dependency-manifest'];
  ids.forEach((id,i)=>{
    const actual=result.find(r=>r.signal_id===id)?.value;
    hardChecks++; if(actual===expected[i])hardMatches++;
    check(()=>assert.equal(actual,expected[i],id));
  });
  for(const row of result) {
    records++; check(()=>{validateRecord(row);valid++});
    if(row.status==='verified'){evidenceTotal++;if(row.evidence.length)supported++;else unsupported++}
  }
}
const context={sha,checked,files:{'README.md':'# Hello\nRun npm test'}};
const claim={value:'Includes a test command',evidence:[{path:'README.md',line:2,quote:'Run npm test'}]};
check(()=>assert.equal(assessSoft('readme-clarity',claim,context).status,'needs_review'));
check(()=>assert.equal(assessSoft('readme-clarity',{...claim,evidence:[{path:'README.md',line:2,quote:'invented'}]},context).status,'unknown'));
check(()=>assert.equal(assessSoft('readme-clarity',{value:'guess',evidence:[]},context).status,'unknown'));
check(()=>assert.throws(()=>validateRecord({signal_id:'readme'})));
check(()=>assert.equal(fixtures.length>=10,true));
const pass=failed===0&&hardMatches===hardChecks&&valid===records&&unsupported===0;
console.log(JSON.stringify({result:pass?'PASS':'FAIL',tests_passed:passed,tests_failed:failed,fixtures:fixtures.length,
  schema_valid_pct:100*valid/records,evidence_coverage_pct:100*supported/evidenceTotal,
  unsupported_claims:unsupported,hard_accuracy_pct:100*hardMatches/hardChecks},null,2));
process.exitCode=pass?0:1;
