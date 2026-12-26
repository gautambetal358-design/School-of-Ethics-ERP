import { useState } from "react";
import { Link, useOutletContext, useParams } from "react-router-dom";
import { Printer, Download, LayoutGrid, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { downloadCsv, errorText, money, shortDate, useApi, useLoad } from "@/erp/api";
import { Badge, Card, Empty, Field, Loading, PageHead } from "@/erp/ui";

const show = (f, v) => (v === "" || v == null ? "—" : f.type === "money" ? money(v) : f.type === "date" ? shortDate(v) : f.type === "select" && f.name === "status" ? <Badge>{v}</Badge> : String(v));

// All modules, grouped.
export function Modules() {
  const { can } = useOutletContext();
  const { data, error } = useLoad("/registers");

  if (!data) return <Loading error={error} />;

  const groups = [...new Set(data.map((m) => m.group))];

  // ही कार्ड्स More Modules मधून लपवली जातील.
  const hiddenTitles = new Set([
    "transfers",
    "timetable",
    "vehicles & drivers",
    "routes",
  ]);

  // System मॉड्यूल्स एकाच grid मध्ये दाखवा.
  const systemModules = [
    {
      to: "/erp/users",
      title: "User Control",
      description: "Manage user logins, roles and access",
      permission: "user:manage",
    },
    {
      to: "/erp/exams",
      title: "Examinations",
      description: "Manage exams and student marks",
      permission: "marks:read",
    },
    {
      to: "/erp/fees",
      title: "Fees & Finance",
      description: "Manage student fees and finance",
      permission: "fee:read",
    },
    {
      to: "/erp/van-tracking",
      title: "Van Tracking",
      description: "Manage school vehicles and tracking",
      permission: "transport:read",
    },
    {
      to: "/erp/field",
      title: "Survey & Mobilization",
      description: "Manage surveys and field mobilization",
      permission: null,
    },
  ].filter((module) => !module.permission || can(module.permission));

  return (
    <div data-testid="erp-modules">
      <PageHead
        icon={LayoutGrid}
        title="More Modules"
        text="Record registers for academics, HR, library, transport, hostel and more"
      />

      {systemModules.length > 0 && (
        <section className="erp-modgroup">
          <h2>System</h2>

          <div className="erp-modgrid">
            {systemModules.map((module) => (
              <Link
                key={module.to}
                to={module.to}
                className="erp-modcard"
              >
                <b>{module.title}</b>
                <span>{module.description}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {groups.map((group) => {
        const visibleModules = data.filter(
          (module) =>
            module.group === group &&
            !hiddenTitles.has(module.title.trim().toLowerCase())
        );

        if (visibleModules.length === 0) return null;

        return (
          <section key={group} className="erp-modgroup">
            <h2>{group}</h2>

            <div className="erp-modgrid">
              {visibleModules.map((module) => (
                <Link
                  key={module.key}
                  to={`/erp/r/${module.key}`}
                  className="erp-modcard"
                  data-testid={`module-${module.key}`}
                >
                  <b>{module.title}</b>
                  <span>{module.description}</span>
                  <small>
                    {module.count} record
                    {module.count === 1 ? "" : "s"}
                  </small>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function RecordDialog({ reg, row, onClose, onSaved }) {
  const api = useApi();
  const isPayroll = reg.key === "payroll";
  const { data: staffData, error: staffError } = useLoad(
    isPayroll ? "/staff" : ""
  );

  const [form, setForm] = useState(
    row ||
      Object.fromEntries(
        reg.fields.map((f) => [
          f.name,
          f.type === "select" && f.required ? f.options[0] : "",
        ])
      )
  );
  const [saving, setSaving] = useState(false);

  const staff = staffData?.staff || [];
  const matchingStaff = staff.find(
    (person) => person.name === form.employee_name
  );

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);

    try {
      await (
        row
          ? api("put", `/registers/${reg.key}/${row.id}`, form)
          : api("post", `/registers/${reg.key}`, form)
      );
      toast.success("Saved");
      onSaved();
    } catch (err) {
      toast.error(errorText(err));
      setSaving(false);
    }
  };

  const input = (f) => {
    if (isPayroll && f.name === "employee_name") {
      const selectedValue =
        form.employee_id ||
        matchingStaff?.id ||
        (form.employee_name ? "__existing__" : "");

      return (
        <select
          value={selectedValue}
          required={f.required}
          disabled={!staffData}
          data-testid="record-employee_name-input"
          onChange={(e) => {
            const person = staff.find((item) => item.id === e.target.value);

            if (person) {
              setForm({
                ...form,
                employee_id: person.id,
                employee_name: person.name,
                basic: String(person.salary ?? 0),
              });
            } else if (e.target.value === "") {
              setForm({
                ...form,
                employee_id: "",
                employee_name: "",
                basic: "",
              });
            }
          }}
        >
          {!staffData && <option value="">Loading staff…</option>}
          {staffData && <option value="">Select employee</option>}

          {form.employee_name && !matchingStaff && (
            <option value="__existing__">
              {form.employee_name} (saved record)
            </option>
          )}

          {staff.map((person) => (
            <option key={person.id} value={person.id}>
              {person.name}
              {person.employee_no ? ` · ${person.employee_no}` : ""}
            </option>
          ))}
        </select>
      );
    }

    const props = {
      value: form[f.name] ?? "",
      required: f.required,
      onChange: (e) =>
        setForm({ ...form, [f.name]: e.target.value }),
      "data-testid": `record-${f.name}-input`,
    };

    if (f.type === "select") {
      return (
        <select {...props}>
          {!f.required && <option value="">—</option>}
          {f.options.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
      );
    }

    return (
      <input
        {...props}
        type={
          { number: "number", money: "number", date: "date", time: "time" }[
            f.type
          ] || "text"
        }
        min={f.type === "number" || f.type === "money" ? 0 : undefined}
        step="any"
      />
    );
  };

  return (
    <div className="erp-modal" data-testid="record-dialog">
      <form className="wide" onSubmit={submit}>
        <header>
          <h2>{row ? "Edit" : "Add"} – {reg.title}</h2>
          <button
            type="button"
            className="erp-icon"
            onClick={onClose}
            data-testid="record-dialog-close"
          >
            <X size={18} />
          </button>
        </header>

        {isPayroll && staffError && (
          <p className="erp-note">Staff list load झाली नाही: {staffError}</p>
        )}

        <div className="erp-fields" style={{ marginTop: 16 }}>
          {reg.fields.map((f) => (
            <Field
              key={f.name}
              label={f.label + (f.type === "money" ? " (₹)" : "")}
              required={f.required}
              wide={f.type === "textarea"}
            >
              {input(f)}
            </Field>
          ))}
        </div>

        {isPayroll && (
          <p className="erp-note">
            Employee निवडल्यावर Basic Pay मध्ये profile मधील मासिक पगार येईल.
          </p>
        )}

        <div className="erp-formactions" style={{ marginTop: 18 }}>
          <button
            type="button"
            className="erp-btn ghost"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            className="erp-btn"
            disabled={saving || (isPayroll && !staffData)}
            data-testid="record-save-button"
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </div>
  );
}
export default function Register() {
  const { key } = useParams();
  const { can } = useOutletContext();
  const api = useApi();
  const { data: reg, error, reload } = useLoad(`/registers/${key}`);
  const [dialog, setDialog] = useState(null);
  const [query, setQuery] = useState("");

  if (!reg || reg.key !== key) return <Loading error={error} />;

  const rows = reg.rows.filter((r) =>
    reg.fields.some((f) =>
      String(r[f.name] ?? "").toLowerCase().includes(query.toLowerCase())
    )
  );

  const totals = reg.fields
    .filter((f) => f.type === "money")
    .map(
      (f) =>
        `${f.label}: ${money(
          rows.reduce((total, r) => total + Number(r[f.name] || 0), 0)
        )}`
    );

  const remove = async (r) => {
    if (!window.confirm("Delete this record?")) return;

    try {
      await api("delete", `/registers/${key}/${r.id}`);
      reload();
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  return (
    <div data-testid="erp-register">
      <p className="erp-crumbs">
        <Link to="/erp/modules">More Modules</Link> › {reg.group} › {reg.title}
      </p>

      <PageHead icon={LayoutGrid} title={reg.title} text={reg.description}>
        {key === "timetable" && (
          <Link
            className="erp-btn ghost"
            to="/erp/timetable"
            data-testid="timetable-grid-link"
          >
            Weekly grid view
          </Link>
        )}

        <button
          className="erp-btn ghost"
          onClick={() =>
            downloadCsv(`${key}.csv`, [
              reg.fields.map((f) => f.label),
              ...rows.map((r) => reg.fields.map((f) => r[f.name])),
            ])
          }
          data-testid="register-export-button"
        >
          <Download size={16} /> Export
        </button>

        <button
          className="erp-btn"
          onClick={() => setDialog({})}
          data-testid="register-add-button"
        >
          <Plus size={16} /> Add
        </button>
      </PageHead>

      <div className="erp-filters">
        <div className="erp-search">
          <Search size={18} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search…"
            data-testid="register-search-input"
          />
        </div>
      </div>

      <Card className="flush" testid="register-card">
        {rows.length ? (
          <div className="erp-table-wrap">
            <table className="erp-table" data-testid="register-table">
              <thead>
                <tr>
                  {reg.fields.map((f) => (
                    <th key={f.name}>{f.label}</th>
                  ))}
                  <th>Actions</th>
                </tr>
              </thead>

              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    {reg.fields.map((f) => (
                      <td
                        key={f.name}
                        className={f.type === "textarea" ? "wrap" : ""}
                      >
                        {show(f, r[f.name])}
                      </td>
                    ))}

                    <td className="erp-actions">
                      {(key === "expenses" || key === "payroll") && (
                        <Link
                          title={key === "payroll" ? "Salary slip" : "Cash voucher"}
                          to={`/erp/print/${key}/${r.id}`}
                          className="erp-icon"
                          data-testid={`record-print-${r.id}`}
                        >
                          <Printer size={16} />
                        </Link>
                      )}

                      <button
                        title="Edit"
                        onClick={() => setDialog(r)}
                        data-testid={`record-edit-${r.id}`}
                      >
                        <Pencil size={16} />
                      </button>

                      {can("register:delete") && (
                        <button
                          title="Delete"
                          className="danger"
                          onClick={() => remove(r)}
                          data-testid={`record-delete-${r.id}`}
                        >
                          <Trash2 size={16} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>
            {reg.rows.length
              ? "Nothing matches this search."
              : "No records yet. Use “Add” to create the first one."}
          </Empty>
        )}

        {totals.length > 0 && rows.length > 0 && (
          <div className="erp-formactions pad">
            <b data-testid="register-totals">
              {rows.length} records · {totals.join(" · ")}
            </b>
          </div>
        )}
      </Card>

      {dialog && (
        <RecordDialog
          reg={reg}
          row={dialog.id ? dialog : null}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            reload();
          }}
        />
      )}
    </div>
  );
}