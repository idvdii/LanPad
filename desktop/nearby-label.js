'use strict'

// Shared by the Node service and the browser bundle. Discovery advertises only
// a name that the owner explicitly chose. No automatic OS host name fallback.
function validAlias(value){
 return typeof value==='string'&&value.length<=16&&value===value.trim()&&
  /^[\p{L}\p{N} _().（）-]*$/u.test(value)&&(value===''||/[\p{L}\p{N}]/u.test(value))
}
function nearbyLabel(type,fp,alias){
 return (alias&&validAlias(alias)?alias:type+(type==='Android'?' 手机':' 电脑'))+' · '+fp.slice(0,4)
}
module.exports={validAlias,nearbyLabel}
