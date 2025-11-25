import React from 'react';

interface ControlsProps {
  colorTheme: 'rainbow' | 'monochrome' | 'random' | 'blue';
  setColorTheme: (theme: 'rainbow' | 'monochrome' | 'random' | 'blue') => void;
  showBorders: boolean;
  setShowBorders: (show: boolean) => void;
  borderWidth: number;
  setBorderWidth: (width: number) => void;
  oceanColor: string;
  setOceanColor: (color: string) => void;
}

const Controls: React.FC<ControlsProps> = ({
  colorTheme,
  setColorTheme,
  showBorders,
  setShowBorders,
  borderWidth,
  setBorderWidth,
  oceanColor,
  setOceanColor,
}) => {
  return (
    <div style={{
      position: 'absolute',
      top: '20px',
      right: '20px',
      zIndex: 1000,
      backgroundColor: 'rgba(255, 255, 255, 0.9)',
      padding: '20px',
      borderRadius: '8px',
      boxShadow: '0 2px 10px rgba(0,0,0,0.2)',
      width: '250px',
      fontFamily: 'sans-serif'
    }}>
      <h3 style={{ marginTop: 0 }}>Map Settings</h3>
      
      <div style={{ marginBottom: '15px' }}>
        <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold' }}>Color Theme</label>
        <select 
          value={colorTheme} 
          onChange={(e) => setColorTheme(e.target.value as any)}
          style={{ width: '100%', padding: '5px' }}
        >
          <option value="rainbow">Rainbow</option>
          <option value="monochrome">Monochrome</option>
          <option value="random">Random</option>
          <option value="blue">Blue</option>
        </select>
      </div>

      <div style={{ marginBottom: '15px' }}>
        <label style={{ display: 'flex', alignItems: 'center', cursor: 'pointer' }}>
          <input 
            type="checkbox" 
            checked={showBorders} 
            onChange={(e) => setShowBorders(e.target.checked)}
            style={{ marginRight: '10px' }}
          />
          <span style={{ fontWeight: 'bold' }}>Show Borders</span>
        </label>
      </div>

      {showBorders && (
        <div style={{ marginBottom: '15px' }}>
          <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold' }}>Border Width: {borderWidth}px</label>
          <input 
            type="range" 
            min="0.5" 
            max="5" 
            step="0.5" 
            value={borderWidth} 
            onChange={(e) => setBorderWidth(parseFloat(e.target.value))}
            style={{ width: '100%' }}
          />
        </div>
      )}

      <div style={{ marginBottom: '15px' }}>
        <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold' }}>Ocean Color</label>
        <input 
          type="color" 
          value={oceanColor} 
          onChange={(e) => setOceanColor(e.target.value)}
          style={{ width: '100%', height: '40px', cursor: 'pointer' }}
        />
      </div>
    </div>
  );
};

export default Controls;
