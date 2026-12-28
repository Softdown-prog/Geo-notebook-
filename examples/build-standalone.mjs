// Small project-local bundler for this demo's named, relative ESM imports.
// No third-party packages. Unsupported syntax fails explicitly.
import {readFileSync,writeFileSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

export function buildStandalone(directory){
  const dir=typeof directory==='string'?directory:fileURLToPath(directory)
  const modules=new Map(),chunks=[]
  function collect(file){
    if(modules.has(file)){
      const existing=modules.get(file)
      if(!existing.done)throw new Error('cyclic_import:'+file)
      return existing
    }
    const m={id:'__module'+modules.size,done:false,names:[]}
    modules.set(file,m)
    let source=readFileSync(file,'utf8')
    source=source.replace(/^import (\* as \w+|\{[\w, ]+\}) from '([^']+)'\s*$/gm,(_,binding,path)=>{
      if(!path.startsWith('.'))throw new Error('external_import:'+path)
      const imported=collect(resolve(dirname(file),path))
      return 'const '+binding.replace('* as ','')+'='+imported.id+';'
    })
    source=source.replace(/^export (function|class|const) (\w+)/gm,(_,type,name)=>{
      m.names.push(name);return type+' '+name
    })
    if(/^(?:import|export)\s/m.test(source))throw new Error('unsupported_esm:'+file)
    chunks.push('const '+m.id+'=(()=>{\n'+source+'\nreturn {'+m.names.join(',')+'};\n})();')
    m.done=true;return m
  }
  collect(resolve(dir,'app.mjs'))
  const template=readFileSync(resolve(dir,'index.html'),'utf8')
  const css=readFileSync(resolve(dir,'style.css'),'utf8')
  const license=readFileSync(resolve(dir,'../../LICENSE.md'),'utf8')
  const html=template.replace('<!doctype html>',()=> '<!doctype html>\n<!--\n'+license.replace(/--/g,'—')+'\n-->').replace('<link rel="stylesheet" href="./style.css">',()=>'<style>\n'+css+'\n</style>')
    .replace('<script type="module" src="./app.mjs"></script>',()=>'<script>\n"use strict";\n'+chunks.join('\n').replace(/<\/script/gi,'<\\/script')+'\n</script>')
  if(html===template||html.includes('src="./app.mjs"'))throw new Error('template_mismatch')
  writeFileSync(resolve(dir,'standalone.html'),html)
  console.log('standalone.html:',Buffer.byteLength(html),'bytes')
}
