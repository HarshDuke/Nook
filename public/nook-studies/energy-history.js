const dayMs=86400000;
const iso=date=>date.toISOString().slice(0,10);
const monthName=date=>date.toLocaleDateString('en-US',{month:'short',timeZone:'UTC'});

export function openEnergyHistory(dialog,site,trace){
  const baseYear=new Date(trace.start).getUTCFullYear();
  const endYear=new Date().getUTCFullYear()-1, firstYear=endYear-2;
  const samplesPerDay=Math.round(24/trace.dt);
  const find=id=>dialog.querySelector('#'+id);
  const year=find('energyYear'),month=find('energyMonth'),day=find('energyDay'),hour=find('energyHour');
  const tabs=[...dialog.querySelectorAll('[data-period]')];
  let period='Yearly';
  const yearEnd=endYear+'-12-31';
  year.replaceChildren(...Array.from({length:3},(_,i)=>new Option(firstYear+i,firstYear+i)));
  year.value=endYear;month.min=firstYear+'-01';month.max=endYear+'-12';month.value=endYear+'-12';
  day.min=firstYear+'-01-01';day.max=yearEnd;day.value=yearEnd;
  hour.replaceChildren(...Array.from({length:24},(_,h)=>new Option(String(h).padStart(2,'0')+':00',h)));
  find('energyCampus').textContent=site.name;
  find('energyBasis').textContent='Modeled history (UTC). The '+(site.code===site.profile?'campus':site.profile)+' profile repeats across years. Each 15-second value holds its 15-minute average.';
  function dayStart(date){
    const m=date.getUTCMonth(),d=Math.min(date.getUTCDate(),new Date(Date.UTC(baseYear,m+1,0)).getUTCDate());
    return (Date.UTC(baseYear,m,d)-Date.UTC(baseYear,0,1))/dayMs*samplesPerDay;
  }
  function dailyMWh(date){
    const start=dayStart(date);let sum=0;
    for(let k=0;k<samplesPerDay;k++)sum+=trace.load[start+k];
    return sum*trace.dt/1000;
  }
  function render(){
    for(const tab of tabs) tab.setAttribute('aria-pressed',String(tab.dataset.period===period));
    for(const [control,visible] of [[year,period==='Yearly'],[month,period==='Monthly'],[day,period==='Daily'],[hour,period==='Daily']])control.parentElement.hidden=!visible;
    const tbody=find('energyRows');tbody.replaceChildren();
    const daily=period==='Daily',unit=daily?'MW':'MWh';
    find('energyUnit').textContent=daily?'Average load (MW)':'Consumption (MWh)';
    const rows=[];
    if(period==='Yearly'){
      for(let m=0;m<12;m++){
        let total=0;const n=new Date(Date.UTC(+year.value,m+1,0)).getUTCDate();
        for(let d=1;d<=n;d++)total+=dailyMWh(new Date(Date.UTC(+year.value,m,d)));
        rows.push([monthName(new Date(Date.UTC(+year.value,m,1))),total]);
      }
    }else if(period==='Monthly' && month.value && month.validity.valid){
      const [y,m]=month.value.split('-').map(Number);
      for(let d=1;d<=new Date(Date.UTC(y,m,0)).getUTCDate();d++){
        const date=new Date(Date.UTC(y,m-1,d));rows.push([iso(date),dailyMWh(date)]);
      }
    }else if(daily && day.value && day.validity.valid){
      const start=dayStart(new Date(day.value+'T00:00:00Z'));
      for(let i=0;i<240;i++){
        const sec=+hour.value*3600+i*15, timestamp=new Date(sec*1000).toISOString().slice(11,19);
        rows.push([timestamp,trace.load[start+Math.floor(sec/(trace.dt*3600))]/1000]);
      }
    }
    const peak=Math.max(...rows.map(r=>r[1]),1);
    for(const [label,value] of rows){
      const tr=tbody.insertRow();tr.insertCell().textContent=label;
      const cell=tr.insertCell(),bar=document.createElement('i');
      bar.style.width=(value/peak*100)+'%';cell.append(bar);
      tr.insertCell().textContent=value.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
    }
    find('energyTotal').textContent=!rows.length?'Select a date within the displayed years.':daily?'15-second intervals · '+day.value:'Total · '+Math.round(rows.reduce((s,r)=>s+r[1],0)).toLocaleString('en-US')+' '+unit;
  }
  for(const control of [year,month,day,hour])control.onchange=render;
  for(const tab of tabs)tab.onclick=()=>{period=tab.dataset.period;render()};
  render();dialog.showModal();
}
