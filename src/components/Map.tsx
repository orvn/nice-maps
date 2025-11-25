import React, { useEffect, useState } from 'react';
import { MapContainer, GeoJSON, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';

interface MapProps {
  colorTheme: 'rainbow' | 'monochrome' | 'random' | 'blue';
  showBorders: boolean;
  borderWidth: number;
  oceanColor: string;
}

const MapComponent: React.FC<MapProps> = ({ colorTheme, showBorders, borderWidth, oceanColor }) => {
  const [geoJsonData, setGeoJsonData] = useState<any>(null);

  useEffect(() => {
    fetch('/countries.json')
      .then((res) => res.json())
      .then((data) => setGeoJsonData(data));
  }, []);

  const getColor = (feature: any) => {
    if (colorTheme === 'random') {
      return '#' + Math.floor(Math.random()*16777215).toString(16);
    }
    if (colorTheme === 'monochrome') {
      return '#cccccc';
    }
    if (colorTheme === 'blue') {
        return '#4a90e2';
    }
    // Rainbow/Default based on name length or something deterministic but varied
    const name = feature.properties.name || '';
    const hash = name.split('').reduce((acc: number, char: string) => acc + char.charCodeAt(0), 0);
    const hue = hash % 360;
    return `hsl(${hue}, 70%, 50%)`;
  };

  const style = (feature: any) => {
    return {
      fillColor: getColor(feature),
      weight: showBorders ? borderWidth : 0,
      opacity: 1,
      color: 'white',
      dashArray: '3',
      fillOpacity: 0.7,
    };
  };

  // Component to update map background
  const MapBackground = () => {
    const map = useMap();
    useEffect(() => {
      map.getContainer().style.background = oceanColor;
    }, [oceanColor, map]);
    return null;
  };

  return (
    <div style={{ height: '100vh', width: '100vw' }}>
      <MapContainer center={[20, 0]} zoom={2} style={{ height: '100%', width: '100%' }} minZoom={2}>
        <MapBackground />
        {/* Optional: Add a base tile layer if desired, but for political map we might just want the countries */}
        {/* <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" /> */}
        
        {geoJsonData && (
          <GeoJSON 
            key={`${colorTheme}-${showBorders}-${borderWidth}`} // Force re-render on prop change
            data={geoJsonData} 
            style={style} 
          />
        )}
      </MapContainer>
    </div>
  );
};

export default MapComponent;
