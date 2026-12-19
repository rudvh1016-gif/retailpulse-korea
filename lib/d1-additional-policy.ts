/** A discovery pin by itself grants no scheduled write access. */
export function extraRolePlan(env:NodeJS.ProcessEnv,automatic:boolean) {
  const mode=env.HISTORY_OPERATION;
  const manual=mode==='preview-extra'||mode==='copy-extra';
  const pin=env.RPK_D1_EXTRA_PIN?.trim();
  const recurring=automatic&&mode==='distribute'&&env.RPK_D1_EXTRA_ENABLED==='true';
  if(!manual&&!recurring)return null;
  if(env.GITHUB_REF!=='refs/heads/main'||env.GITHUB_EVENT_NAME!=='workflow_dispatch'||env.GITHUB_RUN_ATTEMPT!=='1'||
     env.GITHUB_WORKFLOW_REF!=='rudvh1016-gif/retailpulse-korea/.github/workflows/'+(manual?'distribute-history':'collect-realtime')+'.yml@refs/heads/main'||
     manual===automatic)throw Error('HISTORY_INVALID_OPERATION');
  const apply=mode!=='preview-extra';
  if ((pin||apply)&&!/^[a-f0-9]{64}$/.test(pin??'')) throw Error('HISTORY_INVALID_TARGET');
  return {manual,apply,approvedPin:pin};
}
