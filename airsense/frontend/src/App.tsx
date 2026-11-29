import {QueryClient, QueryClientProvider, useQueryClient} from '@tanstack/react-query';
import {AnimatePresence, MotionConfig, motion} from 'motion/react';
import {useState} from 'react';
import {ErrorBoundary} from './components/ErrorBoundary';
import {Layout, type NavTab} from './components/Layout';
import {OnboardingModal} from './components/OnboardingModal';
import {useTheme} from './hooks/useTheme';
import {AiStudioPage} from './pages/AiStudioPage';
import {AlertsPage} from './pages/AlertsPage';
import {ChatPage} from './pages/ChatPage';
import {DashboardPage} from './pages/DashboardPage';
import {HouseholdPage} from './pages/HouseholdPage';
import {InsightsPage} from './pages/InsightsPage';
import {LandingPage} from './pages/LandingPage';
import {LiveLocationsReportPage} from './pages/LiveLocationsReportPage';
import {MapPage} from './pages/MapPage';
import type {HealthProfileId} from './styles/tokens';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      refetchOnWindowFocus: false,
    },
  },
});

const PAGE_EASE = [0.16, 1, 0.3, 1] as const;

function AirSenseShell() {
  const qc = useQueryClient();
  const {theme, toggleTheme} = useTheme();
  const [view, setView] = useState<'landing' | 'workspace'>('landing');
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [pendingChatPrompt, setPendingChatPrompt] = useState<string | null>(null);
  const [locality, setLocality] = useState<string>(
    () => window.localStorage.getItem('airsense_locality') || 'Gachibowli',
  );
  const [profile, setProfile] = useState<HealthProfileId>(
    () => (window.localStorage.getItem('airsense_profile') as HealthProfileId) || 'general',
  );
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const updateLocality = (next: string) => {
    setLocality(next);
    window.localStorage.setItem('airsense_locality', next);
  };

  const updateProfile = (next: HealthProfileId) => {
    setProfile(next);
    window.localStorage.setItem('airsense_profile', next);
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await qc.invalidateQueries();
    } finally {
      setRefreshing(false);
    }
  };

  const handleEnterWorkspace = (
    tab: NavTab,
    options?: {locality?: string; prompt?: string},
  ) => {
    if (options?.locality) {
      updateLocality(options.locality);
    }
    if (options?.prompt) {
      setPendingChatPrompt(options.prompt);
    }
    setActiveTab(tab);
    setView('workspace');
    window.scrollTo({top: 0, behavior: 'instant'});
  };

  return (
    <AnimatePresence mode="wait">
      {view === 'landing' ? (
        <motion.div
          key="landing-view"
          initial={{opacity: 0}}
          animate={{opacity: 1}}
          exit={{opacity: 0, y: -6}}
          transition={{duration: 0.2, ease: PAGE_EASE}}
        >
          <LandingPage
            locality={locality}
            onSelectLocality={updateLocality}
            onSelectProfile={updateProfile}
            onEnterWorkspace={handleEnterWorkspace}
            theme={theme}
            onToggleTheme={toggleTheme}
          />
        </motion.div>
      ) : (
        <motion.div
          key="workspace-view"
          initial={{opacity: 0, y: 8}}
          animate={{opacity: 1, y: 0}}
          exit={{opacity: 0}}
          transition={{duration: 0.22, ease: PAGE_EASE}}
        >
          <Layout
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            onBackToLanding={() => setView('landing')}
            locality={locality}
            onSelectLocality={updateLocality}
            profile={profile}
            onSelectProfile={updateProfile}
            theme={theme}
            onToggleTheme={toggleTheme}
            onOpenOnboarding={() => setOnboardingOpen(true)}
            onRefresh={() => void handleRefresh()}
            isRefreshing={refreshing}
          >
            <AnimatePresence mode="wait">
              <motion.div
                key={activeTab}
                initial={{opacity: 0, y: 8}}
                animate={{opacity: 1, y: 0}}
                exit={{opacity: 0, y: -4}}
                transition={{duration: 0.18, ease: PAGE_EASE}}
              >
                {activeTab === 'dashboard' && (
                  <DashboardPage
                    locality={locality}
                    onChangeLocality={updateLocality}
                    profile={profile}
                    onChangeProfile={updateProfile}
                  />
                )}
                {activeTab === 'report' && (
                  <LiveLocationsReportPage
                    onSelectLocalityForDashboard={(loc) => {
                      updateLocality(loc);
                      setActiveTab('dashboard');
                    }}
                  />
                )}
                {activeTab === 'ai' && (
                  <AiStudioPage
                    locality={locality}
                    profile={profile}
                    onChangeProfile={updateProfile}
                  />
                )}
                {activeTab === 'chat' && (
                  <ChatPage
                    locality={locality}
                    initialPrompt={pendingChatPrompt}
                    onConsumeInitialPrompt={() => setPendingChatPrompt(null)}
                  />
                )}
                {activeTab === 'map' && (
                  <MapPage
                    onSelectLocalityForDashboard={(loc) => {
                      updateLocality(loc);
                      setActiveTab('dashboard');
                    }}
                  />
                )}
                {activeTab === 'household' && (
                  <HouseholdPage
                    locality={locality}
                    onSelectLocalityForDashboard={(loc) => {
                      updateLocality(loc);
                      setActiveTab('dashboard');
                    }}
                  />
                )}
                {activeTab === 'alerts' && <AlertsPage defaultLocality={locality} />}
                {activeTab === 'insights' && <InsightsPage locality={locality} />}
              </motion.div>
            </AnimatePresence>
          </Layout>

          <OnboardingModal
            open={onboardingOpen}
            onClose={() => setOnboardingOpen(false)}
            locality={locality}
            profile={profile}
            onSave={(loc, prof) => {
              updateLocality(loc);
              updateProfile(prof);
            }}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <QueryClientProvider client={queryClient}>
          <AirSenseShell />
        </QueryClientProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}
