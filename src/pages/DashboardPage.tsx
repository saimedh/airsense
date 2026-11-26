import {useQuery} from '@tanstack/react-query';
import {useState} from 'react';
import {ApiLocalityError, apiClient} from '../api/client';
import {AdviceCard} from '../components/AdviceCard';
import {BestTimeCard} from '../components/BestTimeCard';
import {ForecastChart} from '../components/ForecastChart';
import {HeroAqiCard} from '../components/HeroAqiCard';
import {HistoricalAqiChart} from '../components/HistoricalAqiChart';
import {PollutantCards} from '../components/PollutantCards';
import type {ActivityId, HealthProfileId} from '../styles/tokens';

interface DashboardPageProps {
  locality: string;
  onChangeLocality: (loc: string) => void;
  profile: HealthProfileId;
  onChangeProfile: (p: HealthProfileId) => void;
}

export function DashboardPage({
  locality,
  onChangeLocality,
  profile,
  onChangeProfile,
}: DashboardPageProps) {
  const [activity, setActivity] = useState<ActivityId>('run');
  const [daylight, setDaylight] = useState<boolean>(false);

  const aqiQuery = useQuery({
    queryKey: ['aqi', locality],
    queryFn: () => apiClient.getAqi(locality),
    retry: (count, err) => !(err instanceof ApiLocalityError) && count < 1,
  });

  const forecastQuery = useQuery({
    queryKey: ['forecast', locality],
    queryFn: () => apiClient.getForecast(locality, 48),
    retry: (count, err) => !(err instanceof ApiLocalityError) && count < 1,
  });

  const historyQuery = useQuery({
    queryKey: ['history', locality, 30],
    queryFn: () => apiClient.getHistory(locality, 30),
    retry: (count, err) => !(err instanceof ApiLocalityError) && count < 1,
  });

  const bestTimeQuery = useQuery({
    queryKey: ['best-time', locality, activity, daylight],
    queryFn: () => apiClient.getBestTime(locality, activity, daylight),
    retry: (count, err) => !(err instanceof ApiLocalityError) && count < 1,
  });

  const currentAqi = aqiQuery.data?.aqi;
  const adviceQuery = useQuery({
    queryKey: ['advice', profile, currentAqi],
    queryFn: () => apiClient.getAdvice(profile, currentAqi ?? 100),
    enabled: currentAqi !== undefined,
  });

  const localitySuggestions =
    aqiQuery.error instanceof ApiLocalityError ? aqiQuery.error.suggestions : [];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-6 flex flex-col">
          <HeroAqiCard
            data={aqiQuery.data}
            isLoading={aqiQuery.isLoading}
            error={aqiQuery.error}
            suggestions={localitySuggestions}
            locality={locality}
            onSearchLocality={onChangeLocality}
          />
        </div>
        <div className="lg:col-span-6 flex flex-col">
          <BestTimeCard
            data={bestTimeQuery.data}
            isLoading={bestTimeQuery.isLoading}
            activity={activity}
            onChangeActivity={setActivity}
            daylight={daylight}
            onToggleDaylight={setDaylight}
          />
        </div>
      </div>

      <ForecastChart
        forecast={forecastQuery.data}
        trend24h={aqiQuery.data?.trend_24h}
        isLoading={forecastQuery.isLoading}
        error={forecastQuery.error}
      />

      <HistoricalAqiChart
        history={historyQuery.data}
        isLoading={historyQuery.isLoading}
        error={historyQuery.error}
      />

      <PollutantCards data={aqiQuery.data} />

      <AdviceCard
        advice={adviceQuery.data}
        profile={profile}
        onChangeProfile={onChangeProfile}
        isLoading={adviceQuery.isLoading}
      />
    </div>
  );
}
