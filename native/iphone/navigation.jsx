import {createElement} from 'react';
export const usePathname=()=>location.pathname;
export const useSearchParams=()=>new URLSearchParams(location.search);
export default function Element(props){
 const attrs={...props};
 for(const k of ['prefetch','scroll','quality','unoptimized','priority','fill','blurDataURL','placeholder'])delete attrs[k];
 return props.href?<a {...attrs}/>:createElement('img',{alt:'',...attrs});
}
