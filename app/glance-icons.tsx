const paths={
  download:'M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  search:'M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM16 16l5 5',
  settings:'M3 6h7m5 0h6M3 12h12m4 0h2M3 18h3m5 0h10M15 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM19 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM11 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
  date:'M4 5h16a1 1 0 0 1 1 1v14H3V6a1 1 0 0 1 1-1ZM3 10h18M8 3v4m8-4v4M8 15h3',
  right:'m9 5 7 7-7 7',down:'m5 9 7 7 7-7',close:'M6 6l12 12M6 18 18 6',
  info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 16v-4m0-4v.2',
  clock:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM12 6v6l4 2',
  hourly:'M4 20v-7h3v7H4Zm6.5 0V4h3v16h-3Zm6.5 0V9h3v11h-3Z',
  tasks:'M8 5H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-3M8 3h8v4H8ZM8 14l3 3 5-6',
  stores:'M3 10h18l-2-6H5ZM5 10v10h14V10m-9 10v-5h4v5',
  board:'M3 5h18v13H3zM7 21h10M12 18v3M7 9h2m3 0h5M7 14h2m3 0h5',
};
export function GlanceIcon({name,size=20}:{name:keyof typeof paths;size?:number}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]}/>
  </svg>;
}

export function SheetClose({onClose}:{onClose:()=>void}){
 return <button className="kr-dismiss" type="button" aria-label="닫기" onClick={onClose}>
  <GlanceIcon name="close" size={32}/>
 </button>;
}
