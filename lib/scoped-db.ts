import type {Prisma} from '@prisma/client'
import {db} from './db'
import {RequestError} from './beta-access'

// Internal only. The caller must supply a server-resolved principal, never request JSON.
export async function scoped<T>(principal:{tenantId:string,id:string},run:(tx:Prisma.TransactionClient)=>Promise<T>){
 const {tenantId,id}=principal
 if(!tenantId||!id)throw new RequestError('Authentication required.',401)
 return db.$transaction(async tx=>{
  if(/^postgres(ql)?:/.test(process.env.DATABASE_URL||'')){
   await tx.$queryRaw`SELECT set_config('radmio.tenant',${tenantId},true)`
  }
  const member=await tx.user.findFirst({where:{id,tenantId},select:{id:true}})
  if(!member)throw new RequestError('Workspace membership required.',403)
  return run(tx)
 },{timeout:5000})
}
