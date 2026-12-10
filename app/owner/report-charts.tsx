// Display-only charts for already loaded owner reports. Unknown is never zero.
// The accessible labels and amounts are visible; color and bars are supplementary.
type Row={label:string;value:number|null;note?:string};
export function ReportBars({title,caption,rows,unit="count"}:{title:string;caption:string;rows:Row[];unit?:"count"|"cents"}){
 const valid=rows.filter(r=>r.value!==null&&Number.isFinite(r.value));
 const max=Math.max(1,...valid.map(r=>Math.abs(r.value!)));
 const format=(v:number)=>unit==="cents"?new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(v/100):new Intl.NumberFormat("en-US",{maximumFractionDigits:3}).format(v);
 const signed=valid.some(r=>r.value!<0);
 return <section className="owner-report-chart" aria-label={title}><h3>{title}</h3><p className="owner-footnote">{caption}</p>{!rows.length?<p className="muted">No data in this report.</p>:<div className="owner-report-bars">{rows.map(r=>{
 const v=r.value!==null&&Number.isFinite(r.value)?r.value:null;
 return <div className="owner-report-row" key={r.label}><div><strong>{r.label}</strong>{r.note&&<small>{r.note}</small>}</div><div className="owner-report-track" data-signed={signed} aria-hidden="true">{v!==null&&<span data-negative={v<0} style={signed?{width:Math.abs(v)/max*50+"%",left:v<0?50-Math.abs(v)/max*50+"%":"50%"}:{width:Math.abs(v)/max*100+"%"}}/>}</div><strong className="owner-report-value">{v===null?"Unknown":format(v)}</strong></div>;
 })}</div>}</section>;
}
export function CapacityBar({booked,capacity,label}:{booked:number;capacity:number;label:string}){
 const valid=Number.isFinite(booked)&&Number.isFinite(capacity)&&capacity>0;
 const ratio=valid?Math.max(0,Math.min(100,booked/capacity*100)):0;
 return <div className="owner-capacity-chart" aria-label={label}><div className="owner-capacity-track" aria-hidden="true"><span style={{width:ratio+"%"}}/></div><small>{valid?booked+" / "+capacity+" booked · "+Math.round(booked/capacity*100)+"% utilized":"Capacity unavailable"}</small></div>;
}
export function StockAvailabilityBar({onHand,reserved,available,unit}:{onHand:number;reserved:number;available:number;unit:string}){
 const valid=[onHand,reserved,available].every(Number.isFinite)&&onHand>0&&reserved>=0&&available>=0&&Math.abs(onHand-reserved-available)<.001;
 return <div className="owner-stock-chart">{valid?<><div className="owner-stock-track" aria-hidden="true"><span style={{width:reserved/onHand*100+"%"}}/><span style={{width:available/onHand*100+"%"}}/></div><small>{Math.round(available/onHand*100)}% of on-hand stock available</small></>:<small>{available<=0?"No positive availability":"Stock ratio unavailable"} · {available} {unit} available</small>}</div>;
}
