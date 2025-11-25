import { useState } from 'react';
import MapComponent from './components/Map';
import Controls from './components/Controls';
import './App.css';

function App() {
  const [colorTheme, setColorTheme] = useState<'rainbow' | 'monochrome' | 'random' | 'blue'>('rainbow');
  const [showBorders, setShowBorders] = useState(true);
  const [borderWidth, setBorderWidth] = useState(1);
  const [oceanColor, setOceanColor] = useState('#aadaff');

  return (
    <div className="App">
      <MapComponent 
        colorTheme={colorTheme}
        showBorders={showBorders}
        borderWidth={borderWidth}
        oceanColor={oceanColor}
      />
      <Controls 
        colorTheme={colorTheme}
        setColorTheme={setColorTheme}
        showBorders={showBorders}
        setShowBorders={setShowBorders}
        borderWidth={borderWidth}
        setBorderWidth={setBorderWidth}
        oceanColor={oceanColor}
        setOceanColor={setOceanColor}
      />
    </div>
  );
}

export default App;
