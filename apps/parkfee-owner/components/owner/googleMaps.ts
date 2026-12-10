type Location={lat:number;lng:number};
type MapEvent={latLng?:{lat:()=>number;lng:()=>number}};
type MapListener={remove:()=>void};
declare global {interface Window { google?:{maps:{
  Map:new (div:HTMLElement,options:Record<string,unknown>)=>{setCenter:(point:Location)=>void;setZoom:(zoom:number)=>void;addListener:(name:string,callback:(event:MapEvent)=>void)=>MapListener};
  Marker:new (options:Record<string,unknown>)=>{addListener:(name:string,callback:()=>void)=>void;setMap:(map:null)=>void;setPosition:(point:Location|null)=>void};
}}}}

let googleLoad:Promise<void>|undefined;
export function loadGoogle(key:string) {
  if (window.google?.maps?.Map) return Promise.resolve();
  return googleLoad??=new Promise<void>((resolve,reject)=>{
    const script=document.createElement("script");
    script.src="https://maps.googleapis.com/maps/api/js?key="+encodeURIComponent(key)+"&v=quarterly";
    script.async=true;
    script.referrerPolicy="strict-origin-when-cross-origin";
    script.onload=()=>resolve();
    script.onerror=()=>{googleLoad=undefined;script.remove();reject(new Error("Map could not load."));};
    document.head.append(script);
  });
}
