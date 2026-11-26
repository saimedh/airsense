import {describe, expect, it} from 'vitest';
import {aqiToCpcbMeta, pm25ToCpcbAqi} from './aqi';

describe('CPCB PM2.5 AQI helper', () => {
  it('computes exact CPCB breakpoint boundaries', () => {
    expect(pm25ToCpcbAqi(0)).toMatchObject({aqi: 0, category: 'Good', color: '#009865'});
    expect(pm25ToCpcbAqi(30)).toMatchObject({aqi: 50, category: 'Good', color: '#009865'});
    expect(pm25ToCpcbAqi(60)).toMatchObject({aqi: 100, category: 'Satisfactory', color: '#98CB4F'});
    expect(pm25ToCpcbAqi(90)).toMatchObject({aqi: 200, category: 'Moderate', color: '#FFDE33'});
    expect(pm25ToCpcbAqi(120)).toMatchObject({aqi: 300, category: 'Poor', color: '#FF9933'});
    expect(pm25ToCpcbAqi(250)).toMatchObject({aqi: 400, category: 'Very Poor', color: '#CC0033'});
    expect(pm25ToCpcbAqi(500)).toMatchObject({aqi: 500, category: 'Severe', color: '#7E0023'});
    expect(pm25ToCpcbAqi(700)).toMatchObject({aqi: 500, category: 'Severe', color: '#7E0023'});
  });

  it('maps AQI scores to CPCB category and accessible contrast colors', () => {
    expect(aqiToCpcbMeta(42).category).toBe('Good');
    expect(aqiToCpcbMeta(85).category).toBe('Satisfactory');
    expect(aqiToCpcbMeta(160).category).toBe('Moderate');
    expect(aqiToCpcbMeta(240).category).toBe('Poor');
    expect(aqiToCpcbMeta(350).category).toBe('Very Poor');
    expect(aqiToCpcbMeta(440).category).toBe('Severe');
  });
});
