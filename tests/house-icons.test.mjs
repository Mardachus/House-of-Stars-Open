import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {iconPaths,iconTab} from '../assets/house-icons.js';

test('the tabs along the top are outline symbols that keep their words for screen readers',()=>{
  assert.deepEqual(Object.keys(iconPaths),['history','writings','chat','backup','lock']);
  const made=[];
  const doc={createElement:t=>{const el={tag:t,attrs:{},children:[],setAttribute(k,v){this.attrs[k]=v;},prepend(c){this.children.unshift(c);}};made.push(el);return el;},
    createElementNS:(ns,t)=>({ns,tag:t,attrs:{},children:[],setAttribute(k,v){this.attrs[k]=v;},append(c){this.children.push(c);}})};
  const parent={kids:[],append(c){this.kids.push(c);}};
  const b=iconTab(parent,'chat','Chat',()=>{},{active:true,doc});
  assert.equal(b.textContent,'Chat');assert.equal(b.attrs['aria-label'],'Chat');assert.equal(b.attrs['aria-current'],'page');
  assert.equal(b.children[0].tag,'svg');assert.equal(b.children[0].attrs.fill,'none');assert.equal(b.children[0].children.length,4);
  const app=readFileSync(new URL('../assets/house-app.js',import.meta.url),'utf8');
  assert.match(app,/iconTab\(nav,'lock','Lock',\(\)=>lock\(\)\);/);
});
