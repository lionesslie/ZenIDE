import { useEffect, useState } from "react";
import * as api from "../api";
import { baseName } from "../utils/path";

export function ImagePreview({ path }: { path: string }) {
  const [source, setSource] = useState("");
  const [error, setError] = useState("");
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    let disposed = false;
    setSource("");
    setError("");
    setZoom(1);
    void api.readImage(path).then((value) => {
      if (!disposed) setSource(value);
    }).catch((reason) => {
      if (!disposed) setError(String(reason));
    });
    return () => { disposed = true; };
  }, [path]);
  return <div className="image-preview">
    <div className="image-preview-toolbar">
      <span>{baseName(path)}</span>
      <div>
        <button onClick={() => setZoom((value) => Math.max(0.1, value - 0.25))}>−</button>
        <span>{Math.round(zoom * 100)}%</span>
        <button onClick={() => setZoom((value) => Math.min(8, value + 0.25))}>+</button>
        <button onClick={() => setZoom(1)}>Reset</button>
      </div>
    </div>
    <div className="image-preview-canvas">
      {error ? <span>{error}</span> : source ? <img src={source} alt={baseName(path)} style={{ width: `${zoom * 100}%` }} /> : <span>Loading image…</span>}
    </div>
  </div>;
}
