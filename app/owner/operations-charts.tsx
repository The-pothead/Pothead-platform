"use client";
import {orderQueueCounts,orderStatusLabel,pickupWorkload} from "../../lib/owner-dashboard";
type QueueOrder=Parameters<typeof pickupWorkload>[0][number];
const states=["confirmed","preparing","ready","collected","cancelled"] as const;
const pickupLabel=(v:string)=>new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}).format(new Date(v));
export default function OperationsCharts({orders,onFilter,stale}:{orders:QueueOrder[];onFilter:(filter:string)=>void;stale:boolean}){
 const counts=orderQueueCounts(orders),workload=pickupWorkload(orders),groups=workload.slice(0,8),max=Math.max(1,...groups.map(g=>g.potatoes));
 const known=states.reduce((sum,s)=>sum+counts[s],0);
 return <div className="owner-analytics-grid">
  <section className="owner-card owner-analytics" aria-labelledby="queue-chart-heading"><div className="owner-card-heading"><h2 id="queue-chart-heading">Order status breakdown</h2><span className="owner-chart-scope">{counts.all} loaded orders</span></div>{stale&&<p className="owner-footnote">Last verified snapshot · refresh required</p>}
   <p className="owner-footnote">Select a status to open its order queue.</p>
   <div className="owner-status-distribution" aria-hidden="true">{states.map(s=><span key={s} data-queue={s} style={{flex:counts[s]}}/>)}{counts.all>known&&<span data-queue="unknown" style={{flex:counts.all-known}}/>}</div>
   <div className="owner-chart-legend">{states.map(s=><button type="button" className="owner-chart-filter" key={s} data-queue={s} onClick={()=>onFilter(s)}><span className="owner-chart-dot" aria-hidden="true"/><span>{orderStatusLabel(s)}</span><span className="owner-chart-track" aria-hidden="true"><span style={{width:(counts.all?counts[s]/counts.all*100:0)+"%"}}/></span><strong>{counts[s]}</strong></button>)}{counts.all>known&&<p className="owner-footnote">{counts.all-known} other status orders</p>}</div>
  </section>
  <section className="owner-card owner-analytics" aria-labelledby="workload-heading"><div className="owner-card-heading"><h2 id="workload-heading">Pickup workload</h2><span className="owner-chart-scope">Active orders</span></div><p className="owner-footnote">Potatoes scheduled per pickup time · Central time · earliest 8 loaded windows.</p>
   {!groups.length?<p className="owner-chart-empty">No active pickup workload in the loaded queue.</p>:<div className="owner-workload-chart">{groups.map(g=><div className="owner-workload-row" key={g.pickup}><div><time dateTime={g.pickup}>{pickupLabel(g.pickup)} CT</time><small>{g.orders} {g.orders===1?"order":"orders"}</small></div><div className="owner-workload-bar" aria-hidden="true"><span style={{width:g.potatoes/max*100+"%"}}/></div><strong>{g.potatoes} <small>{g.potatoes===1?"potato":"potatoes"}</small></strong></div>)}</div>}
   {workload.length>groups.length&&<p className="owner-footnote">{workload.length-groups.length} additional windows in the loaded queue.</p>}
   <button type="button" className="owner-text-button" onClick={()=>onFilter("active")}>View active orders →</button>
  </section>
 </div>;
}
