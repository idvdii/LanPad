// Editor-only compatibility for older Android System WebView releases.
// Define just the operations used by the bundled editor, and preserve native methods.
function missing(owner,key,fn){
 if(typeof owner[key]!=='function')Object.defineProperty(owner,key,{value:fn,configurable:true,writable:true})
}
missing(window,'queueMicrotask',fn=>Promise.resolve().then(fn))
missing(Object,'fromEntries',function(entries){
 const value={}
 for(const [k,v] of entries)Object.defineProperty(value,k,{value:v,enumerable:true,writable:true,configurable:true})
 return value
})
missing(Array.prototype,'flat',function(depth=1){
 const result=[]
 function copy(list,left){
  list.forEach(value=>{
   if(left>0&&Array.isArray(value))copy(value,left-1)
   else result.push(value)
  })
 }
 copy(this,depth)
 return result
})
missing(String.prototype,'replaceAll',function(needle,replacement){
 if(needle instanceof RegExp){
  if(!needle.global)throw new TypeError('Expected a global expression')
  return this.replace(needle,replacement)
 }
 const pattern=String(needle).replace(/[.*+?^$()|[\]{}\\]/g,'\\$&')
 return this.replace(new RegExp(pattern,'g'),replacement)
})
