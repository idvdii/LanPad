export const suffix=name=>String(name).split('.').pop().toLowerCase()
export function category(name){
 if(!/\./.test(name))return ''
 const ext=suffix(name)
 if(/^(jpe?g|png|gif|webp|avif|bmp|heic|heif)$/.test(ext))return 'img'
 if(/^(mp4|m4v|mov|webm|ogv|mkv|avi|3gp|ts|m2ts|mpeg|mpg)$/.test(ext))return 'video'
 if(/^(mp3|m4a|ogg|wav|flac|aac|opus)$/.test(ext))return 'audio'
 if(ext==='pdf')return 'pdf'
 if(/^(docx?|dotx|docm|rtf|odt|wps)$/.test(ext))return 'word'
 if(/^(pptx?|ppsx?|potx|pptm|odp|dps)$/.test(ext))return 'slides'
 if(/^(xlsx?|xlsm|ods|csv|tsv|et)$/.test(ext))return 'sheet'
 if(/^(md|markdown|mdown)$/.test(ext))return 'markdown'
 if(/^(txt|text|log|ini|conf|json|jsonl|xml|yaml|yml|toml|srt|vtt|html?|css|js|jsx|mjs|cjs|tsx|vue|py|java|kt|go|rs|sql|sh|c|cc|cpp|h|hpp|cs|php|rb|bat|ps1|properties|gradle|tex|lua|svg)$/.test(ext))return 'text'
 return ''
}
export const types={text:'纯文本',markdown:'Markdown',word:'文档',slides:'演示文稿',sheet:'电子表格',pdf:'PDF',img:'图片',video:'视频',audio:'音频'}
export function limit(name){
 const type=category(name)
 if(type==='text'||type==='markdown'||/\.(csv|tsv)$/i.test(name))return 8*1048576
 return type==='pdf'?96*1048576:48*1048576
}
export function decode(bytes,enc){
 if(!enc||enc==='auto'){
  if(bytes[0]===255&&bytes[1]===254)enc='utf-16le'
  else if(bytes[0]===254&&bytes[1]===255)enc='utf-16be'
  else{
   try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
   catch{enc='gb18030'}
  }
 }
 return new TextDecoder(enc).decode(bytes)
}
