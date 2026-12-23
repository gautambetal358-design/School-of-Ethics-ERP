import { Bus, CheckCircle2, Phone } from "lucide-react";
import { useLoad } from "@/erp/api";
import { TRIP, vanClock } from "@/erp/DriverApp";
import { TripFacts, usePolling } from "@/erp/Transport";
import { VanMap } from "@/erp/VanMap";
import { Card, Empty, Loading } from "@/erp/ui";

const STATE = { waiting: ["Van is coming", "Your child has not boarded yet."], boarded: ["On the Van", "Your child is on the school van."], at_school: ["Reached School", "Your child has reached school."], dropped: ["Reached Home Stop", "Your child got down at the stop."], missed: ["Not on the Van", "Your child was not marked as boarded on this trip."] };

// Parent app: where the child's school van is, with boarding, departure and arrival times.
export function ParentVan({ studentId }) {
  const { data, error, reload } = useLoad("/transport/my");
  usePolling(reload);
  if (!data) return <Loading error={error} />;
  const row = data.children.find((c) => c.student_id === studentId);
  if (!row) return <Card title="School Van" icon={Bus} testid="parent-van-none"><Empty>Your child is not on a school van. Ask the school office if this is wrong.</Empty></Card>;
  const t = row.trip;
  return (
    <div data-testid="parent-van">
      <Card title={row.van.name} icon={Bus} testid="parent-van-card">
        <dl className="erp-dl" style={{ marginTop: 0 }}><div><dt>Vehicle No.</dt><dd>{row.van.vehicle_no || "—"}</dd></div><div><dt>Driver</dt><dd>{row.van.driver_name || "—"}{row.van.driver_mobile && <> · <a className="erp-link" href={`tel:${row.van.driver_mobile}`} data-testid="parent-van-call"><Phone size={13} style={{ display: "inline" }} /> {row.van.driver_mobile}</a></>}</dd></div><div><dt>Stop</dt><dd>{row.stop?.name || "—"}</dd></div></dl>
      </Card>
      {!t ? <Card testid="parent-van-idle"><Empty>The van has not started a trip today. You will get a notification when your child boards and when the van starts.</Empty></Card> : <Card title={TRIP[t.kind]} testid="parent-van-trip">
        <p className={`ap-ok${t.state === "missed" ? " warn" : ""}`} data-testid="parent-van-state"><CheckCircle2 size={22} /><span><b>{STATE[t.state][0]}</b>{STATE[t.state][1]}</span></p>
        <dl className="erp-dl" style={{ marginTop: 0 }}><div><dt>Boarded</dt><dd data-testid="parent-van-boarded">{vanClock(t.boarded_at)}</dd></div>
          <div><dt>{t.kind === "pickup" ? "Reached School" : "Reached Stop"}</dt><dd data-testid="parent-van-arrived">{vanClock(t.kind === "pickup" ? (t.boarded_at ? t.reached_school_at : null) : t.dropped_at)}</dd></div></dl>
        <TripFacts trip={t} />
        {t.last ? <VanMap last={t.last} track={t.track} school={row.school} stops={row.stop ? [row.stop] : []} stale={t.stale} /> : t.status === "boarding" ? <p className="erp-note">The map appears when the driver starts the trip.</p> : null}
      </Card>}
    </div>
  );
}
