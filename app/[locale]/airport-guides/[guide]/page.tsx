import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AirportTravelGuide, travelGuideMetadata, type TravelGuideSlug } from '../../../airport-travel-guides';
import { airportTravelGuideSlugs, isStagingDeployment, siteOrigin, socialImage } from '../../../seo-config';
import { loadAirportTravelSnapshot } from '../../../../lib/airport-travel-snapshot-server';

type Props={params:Promise<{locale:string;guide:string}>};
export const dynamic='force-dynamic';

function isGuide(guide:string):guide is TravelGuideSlug {
 return airportTravelGuideSlugs.some(slug=>slug===guide);
}

export async function generateMetadata({params}:Props):Promise<Metadata>{
 const {locale,guide}=await params;
 if(locale!=='ko'||!isGuide(guide))return {};
 const {title:heading,description}=travelGuideMetadata[guide];
 const title=heading+' | KORETAIL';
 const url=siteOrigin+'/ko/airport-guides/'+guide;
 return {
  title,description,alternates:{canonical:url},
  openGraph:{title,description,url,siteName:'코리테일 KORETAIL',type:'website',locale:'ko_KR',images:[socialImage]},
  twitter:{card:'summary_large_image',title,description,images:[socialImage]},
  robots:{index:!isStagingDeployment,follow:!isStagingDeployment},
 };
}

export default async function GuidePage({params}:Props){
 const {locale,guide}=await params;
 if(locale!=='ko'||!isGuide(guide))notFound();
 const snapshot=guide==='monthly-passengers'?await loadAirportTravelSnapshot():null;
 return <AirportTravelGuide slug={guide} routes={snapshot?.snapshot.routes}/>;
}
