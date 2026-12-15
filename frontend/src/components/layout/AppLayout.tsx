import { Outlet, useLocation } from "react-router-dom";
import Sidebar from "./Sidebar";
import Header from "./Header";

export default function AppLayout() {
  const location = useLocation();
  const normalizedPath = location.pathname.replace(/\/+$/, '');
  const isEditorRoute = /^\/stories\/[^/]+$/.test(normalizedPath) && !normalizedPath.endsWith('/new');
  const isAssetLibraryRoute = normalizedPath === "/assets";
  const isProductionRoute = normalizedPath === "/production" || normalizedPath.startsWith("/production/");
  const isViewportWorkspace = isAssetLibraryRoute || isProductionRoute;

  if (isEditorRoute) {
    return <Outlet />;
  }

  return (
    <div className={`app ${isViewportWorkspace ? "app--asset-library" : ""}`}>
      <Sidebar />
      <div className="main">
        <Header />
        <div className={`main-inner ${isViewportWorkspace ? "main-inner--asset-library" : ""}`}>
          <Outlet />
        </div>
      </div>
    </div>
  );
}
