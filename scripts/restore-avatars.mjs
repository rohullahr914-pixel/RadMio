import {readFileSync, writeFileSync, existsSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {inflateSync} from 'node:zlib'

// The licensed originals are stored in transport-sized segments outside public/.
const originals=[
 ['01',10,'937af826a225c393bfb7877c3a6913b8b32c5d4848bf65fdd1a63e840afeabba'],
 ['02',15,'430837229e8cc8f99f3381f45b5bb22bc56fe7a11eed2eb21b56e1b6e6d9bd97'],
 ['03',20,'d80e3ac2fcd8531d99a312361501f7fa6345f0f4ab6381588e83e5dbd05f8876']
]
const digest=data=>createHash('sha256').update(data).digest('hex')
for(const [id,count,expected] of originals){
 const filename='public/avatars/business-'+id+'.vrm'
 const segments=Array.from({length:count},(_,i)=>readFileSync('assets/avatars/'+id+'-'+String(i).padStart(2,'0')+'.part'))
 const data=inflateSync(Buffer.concat(segments),{maxOutputLength:16*1024*1024})
 if(digest(data)!==expected)throw Error('Avatar archive checksum failed for '+id)
 if(!existsSync(filename))writeFileSync(filename,data,{flag:'wx'})
 else if(digest(readFileSync(filename))!==expected)throw Error('Unexpected local avatar. Preserve it before restoring '+filename)
}
