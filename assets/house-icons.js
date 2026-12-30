// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// Outline symbols for the tabs along the top: line drawings in the text colour, no fill.
// Each tab keeps its word as its accessible name, tooltip and small caption under the symbol.
const SVG='http://www.w3.org/2000/svg';
export const iconPaths={
  history:['M3.5 12a8.5 8.5 0 1 0 2.6-6.1','M3 4.5v4h4','M12 7.5V12l3 2'],
  writings:['M3 5.5h5.5A3.5 3.5 0 0 1 12 9v10.5a2.8 2.8 0 0 0-2.8-2.5H3z','M21 5.5h-5.5A3.5 3.5 0 0 0 12 9v10.5a2.8 2.8 0 0 1 2.8-2.5H21z'],
  chat:['M20.5 11.5a8 8 0 0 1-11.7 7.1L3.5 20l1.4-4.6a8 8 0 1 1 15.6-3.9z','M8.5 11.5h.01','M12 11.5h.01','M15.5 11.5h.01'],
  backup:['M12 3.5v11','M7.5 10l4.5 4.5 4.5-4.5','M4 16.5v3.5h16v-3.5'],
  lock:['M6 11h12a1.5 1.5 0 0 1 1.5 1.5v6.5A1.5 1.5 0 0 1 18 20.5H6A1.5 1.5 0 0 1 4.5 19v-6.5A1.5 1.5 0 0 1 6 11z','M8 11V8a4 4 0 0 1 8 0v3','M12 15v2']
};
export function icon(name,doc=globalThis.document){
  if(typeof doc?.createElementNS!=='function')return null;
  const svg=doc.createElementNS(SVG,'svg');
  for(const [k,v] of Object.entries({viewBox:'0 0 24 24',width:'24',height:'24',fill:'none',stroke:'currentColor','stroke-width':'1.7','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false'}))svg.setAttribute(k,v);
  for(const d of iconPaths[name]||[]){const p=doc.createElementNS(SVG,'path');p.setAttribute('d',d);svg.append(p);}
  return svg;
}
// A tab button: the symbol, a small caption, and its word for screen readers and long-press.
export function iconTab(parent,name,label,click,{active=false,doc=globalThis.document}={}){
  const b=doc.createElement('button');
  b.type='button';b.className='tab'+(active?' on':'');
  b.setAttribute('aria-label',label);b.title=label;
  if(active)b.setAttribute('aria-current','page');
  // The word is the button's own text (its caption); the symbol goes in front of it.
  b.textContent=label;
  const symbol=icon(name,doc);
  if(symbol)b.prepend?.(symbol);
  if(click)b.onclick=click;
  parent.append(b);
  return b;
}
