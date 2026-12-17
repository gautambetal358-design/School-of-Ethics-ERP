import { Link } from "react-router-dom";
import { CheckCircle2, Inbox, PhoneCall, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { errorText, shortDate, useApi, useLoad } from "@/erp/api";
import { Badge, Card, Empty, Kpi, Loading, PageHead } from "@/erp/ui";

export default function Admissions() {
  const api = useApi();
  const { data, error, reload } = useLoad("/admissions");
  if (!data) return <Loading error={error} />;
  const move = async (row, stage) => {
    try { await api("patch", `/admissions/${row.id}`, { stage, note: row.note }); toast.success(`${row.name}: ${stage}`); reload(); } catch (err) { toast.error(errorText(err)); }
  };
  return (
    <div data-testid="erp-admissions">
      <PageHead icon={Inbox} title="Admissions" text="Website enquiries, from first contact to admitted student" />
      <div className="erp-kpis four">
        <Kpi icon={Inbox} label="New Enquiries" value={data.counts.New} testid="admissions-kpi-new" />
        <Kpi icon={PhoneCall} label="Contacted" value={data.counts.Contacted} tone="blue" testid="admissions-kpi-contacted" />
        <Kpi icon={Users} label="Visited" value={data.counts.Visited} tone="orange" testid="admissions-kpi-visited" />
        <Kpi icon={CheckCircle2} label="Admitted" value={data.counts.Admitted} tone="teal" testid="admissions-kpi-admitted" />
      </div>
      <p className="erp-note">“Admit as Student” opens the admission form with the parent’s phone and class already filled in. Add the child’s details and save; the enquiry is then marked Admitted.</p>
      <Card className="flush" testid="admissions-card">
        {data.enquiries.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="admissions-table">
          <thead><tr><th>Received</th><th>Parent / Guardian</th><th>Phone</th><th>Class Asked</th><th>Message</th><th>Stage</th><th>Action</th></tr></thead>
          <tbody>{data.enquiries.map((e) => (
            <tr key={e.id} data-testid={`admission-row-${e.id}`}>
              <td>{shortDate(e.created_at)}</td><td><b>{e.name}</b></td><td><a className="erp-link" href={`tel:${e.phone}`}>{e.phone}</a></td><td>{e.programme}</td>
              <td className="wrap">{e.message || "—"}</td>
              <td>{e.student_id ? <Badge>Admitted</Badge> : <select value={e.stage} onChange={(ev) => move(e, ev.target.value)} data-testid={`admission-stage-${e.id}`}>{data.stages.filter((s) => s !== "Admitted").map((s) => <option key={s}>{s}</option>)}</select>}</td>
              <td>{e.student_id
                ? <Link className="erp-link" to={`/erp/students/${e.student_id}`} data-testid={`admission-student-${e.id}`}>View student</Link>
                : <Link className="erp-btn" to={`/erp/students/new?enquiry=${e.id}`} data-testid={`admission-admit-${e.id}`}><UserPlus size={15} /> Admit as Student</Link>}</td>
            </tr>))}</tbody>
        </table></div> : <Empty>No website enquiries yet.</Empty>}
      </Card>
    </div>
  );
}
