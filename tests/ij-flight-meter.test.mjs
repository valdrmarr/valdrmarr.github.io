// Deterministic browser callback times. Physical presentation is measured
// separately with ij-frame-pacing.cjs and on a real display.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('../iron-joker/game/perf.js',import.meta.url),'utf8');
function meter(){
  const controls=new Map();
  const node=()=>({children:[],dataset:{},append(child){this.children.push(child)},
    replaceChildren(fragment){this.children=fragment.children},
    addEventListener(name,fn){this[name]=fn}});
  const get=id=>{
    if (!controls.has(id)) controls.set(id,node());
    return controls.get(id);
  };
  let sample,observe,refresh;
  const context={
    document:{getElementById:get,createElement:node,createDocumentFragment:node,addEventListener(){}},
    window:{addEventListener(){},TableFrames:{
      request(fn){assert.ok(!sample);sample=fn;return 1},cancel(){sample=null}
    }},
    TableMotion:{observeFlights(fn){observe=fn}},
    MutationObserver:class {constructor(fn){refresh=fn} observe(){}}
  };
  runInNewContext(source,context);
  assert.equal(observe,null);
  assert.ok(!sample);
  get('fps-enabled').checked=true;
  get('fps-enabled').change();
  const signal={aborted:false};
  return {
    step(time){const fn=sample;sample=null;fn(time)},
    add(kind,clock,delay,duration,token=signal){observe(kind,clock,delay,duration,token)},
    reset(){get('perf-reset').click()},
    close(){get('rules').open=false;refresh()},
    report(){
      get('rules').open=true;
      refresh();
      assert.equal(observe,null);
      assert.ok(!sample);
      return Object.fromEntries(get('perf-flights').children.map(tr=>{
        const [name,...cells]=tr.children.map(c=>c.textContent);
        return [name,cells];
      }));
    }
  };
}

test('a delayed draw excludes the gap before the next card, including both partial edge intervals',()=>{
  const m=meter(), clock={startTime:null,pending:true};
  m.step(0);
  m.add('lottery',clock,100,50);
  m.add('lottery',clock,460,50);
  m.step(400);
  clock.startTime=500;
  clock.pending=false;
  for(const t of [590,610,635,900,970,995,1200])m.step(t);
  // 10 + 25 + 15 ms for each card. The 310 ms between draws is idle.
  assert.deepEqual(m.report()['Жребий'],[40,25,25,0]);
});

test('one deal and one pickup count overlapping flights only once, even across a dropped callback',()=>{
  const m=meter(), clock={startTime:0};
  m.step(0);
  for(const delay of [10,30,50])m.add('deal',clock,delay,60);
  for(let i=0;i<4;i++)m.add('pickup',clock,500,100);
  for(const t of [20,40,90,200,510,535,560,585,800])m.step(t);
  const report=m.report();
  assert.deepEqual(report['Раздача'],[30,50,50,1]);
  assert.deepEqual(report['Взятка'],[40,25,25,0]);
});

test('closing the menu never revives a pending flight and a reset clears all motion rows',()=>{
  const m=meter(), token={aborted:false};
  m.step(0);
  m.add('play',{startTime:1000},0,100,token);
  m.add('trump',{startTime:null,pending:true},0,100);
  m.step(50);
  token.aborted=true;
  m.step(1100);
  m.add('play',{startTime:1110},0,40);
  m.step(1120);
  m.step(1210);
  const report=m.report();
  assert.deepEqual(report['Ход'],[25,30,30,1]);
  assert.deepEqual(report['Козырь'],['—','—','—','—']);
  m.reset();m.close();m.step(1400);m.step(1800);
  for(const values of Object.values(m.report()))assert.deepEqual(values,['—','—','—','—']);
});
