import {useEffect,useRef} from 'react';
import type {NotificationRoute} from '../services/notificationNavigation';
export type NotificationNavigation={route:NotificationRoute;handled:(route:NotificationRoute)=>void};
export function useNotificationNavigation(navigation:NotificationNavigation|undefined,handle:(route:NotificationRoute)=>void,ready=true){
 const handleRef=useRef(handle);handleRef.current=handle;
 const handledRef=useRef<NotificationRoute|null>(null);
 useEffect(()=>{
  if(!navigation||!ready||handledRef.current===navigation.route)return;
  handledRef.current=navigation.route;
  handleRef.current(navigation.route);
  navigation.handled(navigation.route);
 },[navigation,ready]);
}
