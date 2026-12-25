import {useAccessNavigation} from './accessNavigation';
import "./MobileMoreMenu.css";
import { ChevronRight } from "lucide-react";
import { NavLink } from "react-router-dom";
import { navigationGroups, utilityItems } from "./navigation";

const routeFor = (id) => `/dashboard/${id}`;

export default function MobileMoreMenu({ onNavigate }) {
  const allowed = useAccessNavigation();
  return (
    <nav className="db-mobile-more-menu" aria-label="All dashboard sections">
      {navigationGroups.map((group) => (
        <section className="db-mobile-more-group" key={group.title}>
          <p>{group.title}</p>
          <div className="db-mobile-more-list">
            {group.items
              .filter((item) => allowed(item.id))
              .map(({ id, label, icon: Icon }) => (
                <NavLink
                  key={id}
                  to={routeFor(id)}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    `db-mobile-more-link ${isActive ? "active" : ""}`
                  }
                >
                  <Icon size={17} />
                  <span>{label}</span>
                  <ChevronRight size={16} />
                </NavLink>
              ))}
          </div>
        </section>
      ))}
      <section className="db-mobile-more-group">
        <p>Account</p><a className="db-mobile-more-link" href="/organizations">Organization & Team</a>
        <div className="db-mobile-more-list">
          {utilityItems.filter(item=>allowed(item.id)).map(({ id, label, icon: Icon }) => (
            <NavLink
              key={id}
              to={routeFor(id)}
              onClick={onNavigate}
              className={({ isActive }) =>
                `db-mobile-more-link ${isActive ? "active" : ""}`
              }
            >
              <Icon size={17} />
              <span>{label}</span>
              <ChevronRight size={16} />
            </NavLink>
          ))}
        </div>
      </section>
    </nav>
  );
}