'use client';
const flag=(code:string)=>['JP','CN','US','VN'].includes(code)?`/images/airport-flags/${code}.webp`:`/images/airport-flags/fallback/${code.toLowerCase()}.svg`;
export function CountryFlag({code,size=24}:{code:string;size?:number}){if(!'CN JP US VN KR AE AM AT AU BN CA CH CZ DE DK EG ES ET FI FR GB GE GU HK HU ID IN IT KG KH KZ LA LK MM MN MO MP MX MY NL NP NZ PH PL PT QA SG SS TH TM TR TW UZ'.split(' ').includes(code))return <span className="focus-country-code" aria-hidden="true">{/^[A-Z]{2}$/.test(code)?String.fromCodePoint(...[...code].map(letter=>127397+letter.charCodeAt(0))):code}</span>;return <img src={flag(code)} width={size} height={size} alt="" decoding="async"/>;}

