import { useState } from "react";
import styles from "./admin.module.css";

export type Day = { day: string; requests: number; registrations: number };

// Use a common scale to compare submissions and signups on each UTC date.
export function Activity({ daily }: { daily: Day[] }) {
  const [range, setRange] = useState(7);
  const days = daily.slice(-range);
  const peak = Math.max(
    1,
    ...days.flatMap((day) => [day.requests, day.registrations]),
  );
  return (
    <section className={styles.panel}>
      <div className={styles.heading}>
        <h2>Daily activity</h2>
        <select
          aria-label="Activity period"
          value={range}
          onChange={(event) => setRange(Number(event.target.value))}
        >
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
        </select>
      </div>
      <div className={styles.legend}>
        <span>
          Requests · {days.reduce((total, d) => total + d.requests, 0)}
        </span>
        <span>
          Registrations ·{" "}
          {days.reduce((total, d) => total + d.registrations, 0)}
        </span>
      </div>
      <div className={styles.chart}>
        {days.map(({ day, requests, registrations }) => (
          <div
            key={day}
            title={
              day +
              " · " +
              requests +
              " requests, " +
              registrations +
              " registrations"
            }
          >
            <i style={{ height: (requests / peak) * 100 + "%" }} />
            <i style={{ height: (registrations / peak) * 100 + "%" }} />
          </div>
        ))}
      </div>
      <div className={styles.axis}>
        <span>{days[0]?.day}</span>UTC<span>{days.at(-1)?.day}</span>
      </div>
      <details>
        <summary>Daily counts</summary>
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Requests</th>
              <th>Registrations</th>
            </tr>
          </thead>
          <tbody>
            {days.map((day) => (
              <tr key={day.day}>
                <td>{day.day}</td>
                <td>{day.requests}</td>
                <td>{day.registrations}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}
