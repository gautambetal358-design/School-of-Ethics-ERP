import { UserCog } from "lucide-react";
import { toast } from "sonner";
import { errorText, shortDate, useApi, useLoad } from "@/erp/api";
import { Card, Loading, PageHead } from "@/erp/ui";

const LABEL = { admin: "Administrator", staff: "Office staff", teacher: "Teacher (attendance and marks only)", pending: "No access (waiting)" };

export default function Users() {
  const api = useApi();
  const { data, error, reload } = useLoad("/users");
  if (!data) return <Loading error={error} />;
  const change = async (user, role) => {
    try { await api("patch", `/users/${user.user_id}/role`, { role }); toast.success(`${user.email || "User"} is now: ${LABEL[role]}`); } catch (err) { toast.error(errorText(err)); }
    reload();
  };
  return (
    <div data-testid="erp-users">
      <PageHead icon={UserCog} title="Users" text="Decide who can use the ERP" />
      <p className="erp-note">New staff first create their own account from the ERP Login page. They then appear here as “No access (waiting)” until you make them Office staff. Teachers can only mark attendance and enter exam marks. Office staff can manage students, attendance, marks and fee payments, but cannot delete records, change the fee structure or manage users.</p>
      <Card className="flush" testid="users-card">
        <div className="erp-table-wrap"><table className="erp-table" data-testid="users-table"><thead><tr><th>Name</th><th>Email</th><th>Joined</th><th>Access</th></tr></thead>
          <tbody>{data.users.map((u) => <tr key={u.user_id}><td>{u.name || "—"}</td><td>{u.email || u.user_id}</td><td>{shortDate(u.created_at)}</td>
            <td><select value={u.role} onChange={(e) => change(u, e.target.value)} data-testid={`user-role-${u.email}`}>{data.roles.map((r) => <option key={r} value={r}>{LABEL[r] || r}</option>)}</select></td></tr>)}</tbody></table></div>
      </Card>
    </div>
  );
}
