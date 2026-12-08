import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AirportTravelGuide, travelGuideMetadata, type TravelGuideSlug } from '../../../airport-travel-guides';
import { airportTravelGuideSlugs, isStagingDeployment, siteOrigin } from '../../../seo-config';
import { loadAirportTravelSnapshot } from '../../../../lib/airport-travel-snapshot-server';

type Props={params:Promise<{locale:string;guide:string}>};
export const dynamic='force-dynamic';

function isGuide(guide:string):guide is TravelGuideSlug {
 return airportTravelGuideSlugs.some(slug=>slug===guide);
}

export async function generateMetadata({params}:Props):Promise<Metadata>{
 const {locale,guide}=await params;
 if(locale!=='ko'||!isGuide(guide))return {};
 const {title,description}=travelGuideMetadata[guide];
 return {title:title+' | KORETAIL',description,alternates:{canonical:siteOrigin+'/ko/airport-guides/'+guide},
  robots:{index:!isStagingDeployment,follow:!isStagingDeployment}};
}

export default async function GuidePage({params}:Props){
 const {locale,guide}=await params;
 if(locale!=='ko'||!isGuide(guide))notFound();
 const snapshot=guide==='monthly-passengers'?await loadAirportTravelSnapshot():null;
 return <AirportTravelGuide slug={guide} routes={snapshot?.snapshot.routes}/>;
}
