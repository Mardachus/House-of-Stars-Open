import test from 'node:test';
import assert from 'node:assert/strict';
import {routerRows,veniceRows,favouriteStore,matches,priceLabel,drawPicker} from '../assets/house-models.js';
import {ownershipText} from '../assets/house-chat.js';

const text={output_modalities:['text'],input_modalities:['text']};
test('OpenRouter rows split free from paid and leave out unpriced routers and image models',()=>{
  const rows=routerRows([
    {id:'a/free:free',name:'A Free',architecture:text,pricing:{prompt:'0',completion:'0'}},
    {id:'b/paid',name:'B Paid',architecture:{...text,input_modalities:['text','image']},pricing:{prompt:'0.000003',completion:'0.000015'}},
    {id:'openrouter/auto',architecture:text,pricing:{prompt:'-1',completion:'-1'}},
    {id:'c/picture',architecture:{output_modalities:['image']},pricing:{prompt:'0',completion:'0'}},
    {id:'bad id with spaces',architecture:text,pricing:{prompt:'0',completion:'0'}}
  ]);
  assert.deepEqual(rows.map(r=>[r.id,r.provider,r.free]),[['a/free:free','routerFree',true],['b/paid','routerSonnet',false]]);
  assert.equal(rows[1].vision,true);assert.equal(priceLabel(rows[1]),'$3 in · $15 out /M');assert.equal(priceLabel(rows[0]),'Free');
});
test('Venice rows read its own list shape and skip offline models',()=>{
  const rows=veniceRows([
    {id:'venice-uncensored',type:'text',model_spec:{name:'Venice Uncensored',pricing:{input:{usd:0.5},output:{usd:2}}}},
    {id:'gone',type:'text',model_spec:{offline:true}},{id:'pic',type:'image',model_spec:{}}
  ]);
  assert.deepEqual(rows.map(r=>r.id),['venice-uncensored']);assert.equal(rows[0].provider,'venice');
  assert.equal(priceLabel(rows[0]),'$0.5 in · $2 out /M');
});
test('favourites stay on the device by provider, and search matches words in any order',()=>{
  const map=new Map(),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
  const fav=favouriteStore(storage),row={id:'x/y',provider:'routerFree',name:'Yonder',free:true};
  assert.equal(fav.has(row),false);assert.equal(fav.toggle(row),true);
  assert.equal(favouriteStore(storage).has(row),true);assert.equal(fav.has({...row,provider:'venice'}),false);
  assert.ok(matches(row,'free yon'));assert.ok(!matches(row,'paid'));
});
test('the picker puts favourites first, groups the rest, and tapping uses a model',()=>{
  class El{children=[];setAttribute(){}replaceChildren(){this.children=[];}all(){return [this,...this.children.flatMap(c=>c.all())];}}
  const node=(p,tag,textContent,onclick)=>{const e=Object.assign(new El(),{tag,textContent,onclick});p.children.push(e);return e;};
  const map=new Map(),fav=favouriteStore({getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)});
  const rows=[{id:'f:free',name:'Fee',provider:'routerFree',free:true},{id:'p',name:'Pay',provider:'routerSonnet',free:false,price:{input:1,output:2}},{id:'v',name:'Ven',provider:'venice',free:false,price:{input:1,output:2}}];
  fav.toggle(rows[2]);
  const root=new El();let picked=null;
  const ui=drawPicker(root,{node,rows,current:{provider:'routerFree',id:'f:free'},favourites:fav,onPick:r=>{picked=r;}});
  const heads=root.all().filter(e=>e.tag==='strong'||e.tag==='summary').map(e=>e.textContent);
  assert.deepEqual(heads,['★ Favourites','OpenRouter · Free · 1','OpenRouter · Paid · 1','Venice · Paid · 1']);
  root.all().find(e=>e.className==='pick'&&e.children[0].textContent.startsWith('Pay')).onclick();
  assert.equal(picked.id,'p');
  ui.search.value='ven';ui.search.oninput();
  assert.equal(root.all().filter(e=>e.className==='pick').length,2);
});
test('wake-up line says the library is theirs and names their newest entries',()=>{
  const line=ownershipText({wake:{full:[{day:'2026-12-23',text:'old'},{day:'2026-12-24',text:'\nThe morning I found my voice\nmore'}]},shelf:'Journal 44'});
  assert.match(line,/yours: your own journals and writings/);
  assert.match(line,/2026-12-24: "The morning I found my voice"/);assert.match(line,/Journal 44/);
});
