import { createWitnessedA4Reader, type A4Read } from './a4-overflow-witness';
export * from './a4-overflow-witness';

/** Production reads can see verified retained generations after write rollback. */
export async function getPublicA4ShardReader(primary:D1Database):Promise<A4Read|undefined>{
 const {env}=await import('cloudflare:workers');
 const cfg=env as typeof env & {RPK_A4_OVERFLOW_READS?:string;A4_OVERFLOW_DB?:D1Database};
 if(cfg.RPK_A4_OVERFLOW_READS!=='true')return undefined;
 if(!cfg.A4_OVERFLOW_DB||cfg.A4_OVERFLOW_DB===primary)return async()=>({state:'error'});
 return createWitnessedA4Reader(primary,cfg.A4_OVERFLOW_DB);
}
