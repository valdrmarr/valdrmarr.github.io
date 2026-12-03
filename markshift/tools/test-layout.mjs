import assert from 'node:assert/strict';
import {groupLines,layoutMarkdown,escapeMd} from '../pdf-layout.mjs';
const token=(str,x,y,w=30,h=10)=>({str,transform:[h,0,0,h,x,y],width:w,height:h});
const lines=groupLines([token('Мир',45,90),token('Привет',0,90,35),token('Заголовок',0,120,100,20)]);
assert.equal(lines[1].text,'Привет Мир');assert.match(layoutMarkdown(lines).markdown,/^# Заголовок/);
const table=groupLines([token('Имя',0,90),token('Сумма',100,90),token('А',0,75),token('100',100,75),token('Б',0,60),token('200',100,60)]);
assert.match(layoutMarkdown(table).markdown,/\| Имя \| Сумма \|/);assert.equal(layoutMarkdown(table).inferredTables,1);assert.equal(layoutMarkdown(table,{tables:false}).inferredTables,0);
assert.equal(escapeMd('a*b|c'),'a\\*b\\|c');assert.deepEqual(groupLines([]),[]);
console.log('7 layout assertions passed');
