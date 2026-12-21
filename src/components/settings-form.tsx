"use client";

import { useState } from "react";
import { SaveForm, ThemeSelect } from "./controls";

type Props = {
  action: (formData: FormData) => Promise<void>;
  timezone: string;
  zones: string[];
  experience: string;
  theme: string;
  regions: string[];
  sectors: string[];
  allRegions: string[];
  allSectors: string[];
  practice: boolean;
  real: boolean;
  view: string;
  alertMove: number;
  quietStart: number;
  quietEnd: number;
  notifyInApp: boolean;
  notifyPush: boolean;
  notifyEmail: boolean;
  pushReady: boolean;
  emailReady: boolean;
};

const EXPERIENCE = [
  ["new", "New to investing"],
  ["learning", "Some experience"],
  ["professional", "Experienced"],
] as const;

const hourLabel = (hour: number) => {
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return h + ":00 " + (hour < 12 ? "AM" : "PM");
};

const zoneLabel = (zone: string) => zone.replace(/_/g, " ").replace("/", " · ");

function Chips({ name, options, initial, label }: { name: string; options: string[]; initial: string[]; label: string }) {
  const [picked, setPicked] = useState<string[]>(initial);
  const all = [...options, ...initial.filter((item) => !options.includes(item))];
  return (
    <div className="settings-chips" role="group" aria-label={label}>
      {all.map((item) => {
        const on = picked.includes(item);
        return (
          <label key={item} className={on ? "chip-pick on" : "chip-pick"}>
            <input
              type="checkbox"
              name={name}
              value={item}
              checked={on}
              onChange={() => setPicked((list) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]))}
            />
            {item}
          </label>
        );
      })}
    </div>
  );
}

function Switch({ name, label, help, initial }: { name: string; label: string; help?: string; initial: boolean }) {
  return (
    <label className="toggle-row settings-switch">
      <span>
        <span className="settings-switch-label">{label}</span>
        {help ? <span className="faint small settings-help">{help}</span> : null}
      </span>
      <input type="checkbox" name={name} defaultChecked={initial} />
    </label>
  );
}

export function SettingsForm(props: Props) {
  const [practice, setPractice] = useState(props.practice);
  const [real, setReal] = useState(props.real);
  const [zone, setZone] = useState(props.timezone);
  const zones = props.zones.includes(props.timezone) ? props.zones : [props.timezone, ...props.zones];
  const [zoneList, setZoneList] = useState(zones);
  const detect = () => {
    const found = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!found) return;
    setZoneList((list) => (list.includes(found) ? list : [found, ...list]));
    setZone(found);
  };
  const hours = Array.from({ length: 24 }, (_, hour) => hour);

  return (
    <SaveForm action={props.action} label="Save changes" className="grid settings-form">
      <section className="panel settings-section" aria-labelledby="s-notify">
        <h2 id="s-notify">Notifications & alerts</h2>
        <p className="muted small settings-intro">Choose what Ticq tells you about, and when.</p>
        <label className="field">Morning Brief time zone
          <span className="settings-inline">
            <select name="timezone" value={zone} onChange={(event) => setZone(event.target.value)}>
              {zoneList.map((item) => <option key={item} value={item}>{zoneLabel(item)}</option>)}
            </select>
            <button type="button" className="btn-ghost" onClick={detect}>Use my device&apos;s time zone</button>
          </span>
          <span className="faint small">Your 7am Brief arrives at 7:00 in this time zone.</span>
        </label>
        <label className="field">Alert me when a stock moves by
          <span className="settings-inline">
            <input name="alert_move" type="number" inputMode="decimal" min={0.5} max={20} step={0.5} defaultValue={props.alertMove} />
            <span>% or more in a day</span>
          </span>
        </label>
        <div className="settings-two">
          <label className="field">Quiet hours start
            <select name="quiet_start" defaultValue={props.quietStart}>{hours.map((hour) => <option key={hour} value={hour}>{hourLabel(hour)}</option>)}</select>
          </label>
          <label className="field">Quiet hours end
            <select name="quiet_end" defaultValue={props.quietEnd}>{hours.map((hour) => <option key={hour} value={hour}>{hourLabel(hour)}</option>)}</select>
          </label>
        </div>
        <p className="faint small" style={{ margin: 0 }}>No notifications are sent during quiet hours.</p>
        <div className="toggle-list">
          <Switch name="notify_in_app" label="In the app" help="Show alerts in your Alerts list." initial={props.notifyInApp} />
          <Switch name="notify_push" label="Push notifications" help={props.pushReady ? "Send alerts to this device." : "Not available on this site yet."} initial={props.notifyPush} />
          <Switch name="notify_email" label="Email" help={props.emailReady ? "Send alerts to your email." : "Not available on this site yet."} initial={props.notifyEmail} />
        </div>
      </section>

      <section className="panel settings-section" aria-labelledby="s-feed">
        <h2 id="s-feed">Your feed & interests</h2>
        <p className="muted small settings-intro">Pick the regions and sectors you care about. Ticq uses them to choose stories and lessons.</p>
        <div>
          <p className="settings-label">Regions</p>
          <Chips name="regions" options={props.allRegions} initial={props.regions} label="Regions" />
        </div>
        <div>
          <p className="settings-label">Sectors</p>
          <Chips name="sectors" options={props.allSectors} initial={props.sectors} label="Sectors" />
        </div>
        <div>
          <p className="settings-label" id="s-exp">Investing experience</p>
          <div className="settings-chips" role="radiogroup" aria-labelledby="s-exp">
            {EXPERIENCE.map(([id, label]) => (
              <label key={id} className="chip-pick radio">
                <input type="radio" name="experience" value={id} defaultChecked={props.experience === id} />
                {label}
              </label>
            ))}
          </div>
          <p className="faint small">Adjusts how simply we explain terms and stories. Nothing is hidden.</p>
        </div>
      </section>

      <section className="panel settings-section" aria-labelledby="s-portfolio">
        <h2 id="s-portfolio">Portfolio preferences</h2>
        <div className="toggle-list">
          <label className="toggle-row settings-switch">
            <span><span className="settings-switch-label">Practice portfolio</span><span className="faint small settings-help">Try trades with $10,000 of fake money.</span></span>
            <input type="checkbox" name="practice" checked={practice} onChange={(event) => setPractice(event.target.checked)} />
          </label>
          <label className="toggle-row settings-switch">
            <span><span className="settings-switch-label">Real holdings</span><span className="faint small settings-help">Track the stocks you actually own.</span></span>
            <input type="checkbox" name="real" checked={real} onChange={(event) => setReal(event.target.checked)} />
          </label>
        </div>
        {practice && real ? (
          <div>
            <p className="settings-label" id="s-view">Default view</p>
            <div className="settings-chips" role="radiogroup" aria-labelledby="s-view">
              {[["real", "Real"], ["practice", "Practice"], ["combined", "Combined"]].map(([id, label]) => (
                <label key={id} className="chip-pick radio">
                  <input type="radio" name="view" value={id} defaultChecked={props.view === id} />
                  {label}
                </label>
              ))}
            </div>
            <p className="faint small">Which portfolio opens first when you have both.</p>
          </div>
        ) : (
          <input type="hidden" name="view" value={props.view} />
        )}
      </section>

      <section className="panel settings-section" aria-labelledby="s-look">
        <h2 id="s-look">Appearance</h2>
        <ThemeSelect initial={props.theme} />
      </section>
    </SaveForm>
  );
}
