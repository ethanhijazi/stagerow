// Runs before the page's own scripts, inside its opaque origin.
const previewStorage = `(()=>{
const make=()=>{
  const items=new Map();
  const api={
    getItem:(key)=>items.get(String(key))??null,
    setItem:(key,value)=>{items.set(String(key),String(value))},
    removeItem:(key)=>{items.delete(String(key))},
    clear:()=>items.clear(),
    key:(index)=>[...items.keys()][index]??null,
    get length(){return items.size}
  };
  return new Proxy(api,{
    get:(target,key)=>typeof key==="symbol"||key in target?target[key]:items.get(key),
    set:(target,key,value)=>{items.set(String(key),String(value));return true},
    has:(target,key)=>key in target||items.has(key),
    deleteProperty:(target,key)=>{items.delete(key);return true},
    ownKeys:()=>[...items.keys()],
    getOwnPropertyDescriptor:(target,key)=>items.has(key)?{value:items.get(key),writable:true,enumerable:true,configurable:true}:undefined
  });
};
for(const name of ["localStorage","sessionStorage"]){
  try{void window[name]}catch{try{Object.defineProperty(window,name,{configurable:true,value:make()})}catch{}}
}
document.currentScript.remove();
})()`;

const PREVIEW_STORAGE_SCRIPT = `<script>${previewStorage}</script>`;

/**
 * Previewed pages have an opaque origin, where reading `localStorage` throws, and one unguarded
 * read of a saved score stops a whole game. Gives pages with scripts a storage that lasts until
 * they reload. Works on bytes, because the page's encoding is its own business.
 */
export function withPreviewStorage(html: Uint8Array): Uint8Array {
  // Latin-1 keeps one character per byte, so an index in the text is an index in the page.
  const text = new TextDecoder("latin1").decode(html);
  if (!/<script\b/i.test(text)) return html;
  // Anything before the doctype would put the page in quirks mode.
  const start = /^(?:\u00ef\u00bb\u00bf)?\s*(?:<!--[\s\S]*?-->\s*)*(?:<!doctype[^>]*>)?/i.exec(
    text,
  )![0].length;
  const script = new TextEncoder().encode(PREVIEW_STORAGE_SCRIPT);
  const page = new Uint8Array(html.byteLength + script.byteLength);
  page.set(html.subarray(0, start));
  page.set(script, start);
  page.set(html.subarray(start), start + script.byteLength);
  return page;
}
