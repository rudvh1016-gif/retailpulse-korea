'use client';
import {AirportFocusShell} from './airport-focus-shell';
import type {ComponentProps} from 'react';
import {AirportView} from './airport-view';
import {AirportSceneArtwork} from './airport-scene-model';
import {RoutePassengerPlacement} from './airport-route-country-passengers';
import {airportFocusCopy} from './airport-focus-copy';

export function AirportFocusStatus(props:ComponentProps<typeof AirportView>){
 const copy=airportFocusCopy(props.lang);
 return <AirportFocusShell><AirportSceneArtwork.Provider value="/airport-models/approval-v3"><RoutePassengerPlacement.Provider value={<a className="focus-country-jump" href={`/${props.lang}/airport-countries?mode=passengers${props.date?`&date=${props.date}`:''}`}>{copy.countryJump}</a>}><AirportView {...props}/></RoutePassengerPlacement.Provider></AirportSceneArtwork.Provider></AirportFocusShell>;
}
