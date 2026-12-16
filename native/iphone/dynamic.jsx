import {lazy,Suspense} from 'react';
export default function dynamic(loader,options) {
 const View=lazy(async()=>{const mod=await loader();return {default:mod.default??mod};});
 const Loading=options?.loading;
 return function Screen(props){return <Suspense fallback={Loading?<Loading/>:null}><View {...props}/></Suspense>;};
}
