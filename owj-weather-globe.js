const host=document.getElementById("owjEarthGlobe");
if(host&&window.Cesium){
 const C=window.Cesium;
 const status=document.getElementById("owjGlobeStatus"),pointLabel=document.getElementById("owjGlobePoint"),timeLabel=document.getElementById("owjGlobeTime");
 let viewer=null,radarLayer=null,satelliteLayer=null,marker=null,frames=[];
 const setStatus=t=>{if(status)status.textContent=t;};
 try{
  viewer=new C.Viewer(host,{animation:false,timeline:false,baseLayerPicker:false,geocoder:false,homeButton:false,sceneModePicker:false,navigationHelpButton:false,fullscreenButton:false,infoBox:false,selectionIndicator:false,shouldAnimate:true,imageryProvider:new C.OpenStreetMapImageryProvider({url:"https://tile.openstreetmap.org/"})});
  viewer.scene.globe.enableLighting=true;viewer.scene.skyAtmosphere.show=true;viewer.scene.globe.baseColor=C.Color.fromCssColorString("#102c40");
  viewer.camera.setView({destination:C.Cartesian3.fromDegrees(48,28,21000000)});
  const now=new Date();const day=new Date(now.getTime()-86400000).toISOString().slice(0,10);
  const satUrl="https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_SNPP_CorrectedReflectance_TrueColor/default/"+day+"/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg";
  try{satelliteLayer=viewer.imageryLayers.addImageryProvider(new C.UrlTemplateImageryProvider({url:satUrl,maximumLevel:8,credit:"NASA GIBS / VIIRS SNPP"}));satelliteLayer.alpha=.88;}catch(e){console.warn("NASA satellite layer unavailable",e);}
  const radar=await fetch("https://api.rainviewer.com/public/weather-maps.json",{cache:"no-store"});
  if(radar.ok){const data=await radar.json();frames=(data.radar?.past??[]);const frame=frames.at(-1);if(frame&&data.host){radarLayer=viewer.imageryLayers.addImageryProvider(new C.UrlTemplateImageryProvider({url:data.host+frame.path+"/256/{z}/{x}/{y}/2/1_1.png",maximumLevel:7,credit:"RainViewer"}));radarLayer.alpha=.62;radarLayer.show=false;}}
  document.querySelectorAll("[data-globe-layer]").forEach(btn=>btn.addEventListener("click",()=>{
   document.querySelectorAll("[data-globe-layer]").forEach(b=>b.classList.toggle("active",b===btn));
   const layer=btn.dataset.globeLayer;if(satelliteLayer)satelliteLayer.show=layer==="satellite"||layer==="radar";if(radarLayer)radarLayer.show=layer==="radar";
   if(layer==="satellite")setStatus("تصویر ماهواره‌ای NASA / VIIRS");else if(layer==="radar")setStatus(frames.length?"فریم راداری گذشته از RainViewer":"رادار در دسترس نیست");else setStatus("نمای پایهٔ زمین");
  }));
  const handler=new C.ScreenSpaceEventHandler(viewer.scene.canvas);
  handler.setInputAction(async movement=>{
   const cart=viewer.camera.pickEllipsoid(movement.position,viewer.scene.globe.ellipsoid);if(!cart)return;
   const geo=C.Cartographic.fromCartesian(cart),lat=C.Math.toDegrees(geo.latitude),lon=C.Math.toDegrees(geo.longitude);
   if(marker)viewer.entities.remove(marker);
   marker=viewer.entities.add({position:C.Cartesian3.fromDegrees(lon,lat),point:{pixelSize:10,color:C.Color.CYAN,outlineColor:C.Color.WHITE,outlineWidth:2},label:{text:"مکان انتخاب‌شده",font:"12px sans-serif",fillColor:C.Color.WHITE,outlineColor:C.Color.BLACK,outlineWidth:2,style:C.LabelStyle.FILL_AND_OUTLINE,verticalOrigin:C.VerticalOrigin.BOTTOM}});
   pointLabel.textContent="در حال دریافت دادهٔ نقطه‌ای…";
   try{
    const q=new URLSearchParams({latitude:String(lat),longitude:String(lon),current:"temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,weather_code",timezone:"auto"});
    const res=await fetch("https://api.open-meteo.com/v1/forecast?"+q);if(!res.ok)throw new Error("دادهٔ نقطه‌ای دریافت نشد");
    const d=await res.json(),v=d.current||{};
    pointLabel.textContent="دما "+(v.temperature_2m??"—")+"°C · ابر "+(v.cloud_cover??"—")+"٪ · باد "+(v.wind_speed_10m??"—")+" km/h · بارش "+(v.precipitation??"—")+" mm · فشار "+(v.pressure_msl??"—")+" hPa";
    timeLabel.textContent="Open-Meteo · "+(v.time||new Date().toISOString())+" · "+lat.toFixed(2)+", "+lon.toFixed(2);
   }catch(e){pointLabel.textContent=e.message;timeLabel.textContent=""; }
  },C.ScreenSpaceEventType.LEFT_CLICK);
  timeLabel.textContent="تصویر ماهواره‌ای روز گذشته · NASA GIBS";
  setStatus("زمین سه‌بعدی آماده است");
 }catch(error){setStatus("خطا در بارگذاری زمین سه‌بعدی");host.textContent="نمای سه‌بعدی در این مرورگر بارگذاری نشد: "+error.message;}
}else if(host){host.textContent="کتابخانهٔ نمایش سه‌بعدی بارگذاری نشد.";}
