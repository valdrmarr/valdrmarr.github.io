// Generate saved games with the release's own engine, without waiting for bots.
const fs = require('node:fs'), vm = require('node:vm');
const G = vm.runInNewContext(fs.readFileSync(process.argv[2], 'utf8') + '\nJokerGame');
const fixtures={};
for(const seed of [18,3,19]) {
  let x=seed;
  const s=G.create(500,()=> (x=Math.imul(x,1664525)+1013904223>>>0)/4294967296,'solo',['Владимир',null,null,null]);
  const keep=name=>fixtures[name]=JSON.parse(JSON.stringify(s));
  if(seed===19) {
    for(let i=0;i<80 && !(s.round===2 && s.phase==='bid');i++) {
      if(['bid','play'].includes(s.phase)) G.autoTurn(s,0);
      else G.next(s);
    }
    keep('premium');
    continue;
  }
  G.next(s);
  if(s.phase==='reveal') G.next(s);
  if(seed===18) keep('bid');
  G.bid(s,1);
  if(seed===3) {
    keep('lead');
    continue;
  }
  keep('response');
  G.autoTurn(s,0);
  G.next(s);
  keep('last');
}
console.log(JSON.stringify(fixtures));
