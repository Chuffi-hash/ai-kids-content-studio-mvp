import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import ProductionPipeline from "../components/production/ProductionPipeline";
import { EditorStory } from "../types/editor";
import { ProductionFilter } from "../types/production";
import { fetchEditorStory } from "../services/editor.service";
import { getAllStories, Story } from "../services/story.service";
import { SearchIcon } from "../components/common/Icons";
import "./asset-library.css";
import "../components/production/production-pipeline.css";

const ZERO_COUNTS: Record<ProductionFilter, number> = {
  all: 0, 'needs-work': 0, 'missing-image': 0, 'missing-voice': 0, failed: 0, ready: 0, exports: 0, publish: 0,
};

const FILTER_OPTS: Array<{ id: ProductionFilter; icon: string; label: string }> = [
  { id: 'all',           icon: '🗂️', label: 'All scenes' },
  { id: 'needs-work',    icon: '⚒️', label: 'Needs work' },
  { id: 'missing-image', icon: '🖼️', label: 'Missing images' },
  { id: 'missing-voice', icon: '🎙️', label: 'Missing voice' },
  { id: 'failed',        icon: '❌', label: 'Failed' },
  { id: 'ready',         icon: '✅', label: 'Ready' },
  { id: 'exports',       icon: '📦', label: 'Exports' },
  { id: 'publish',       icon: '🚀', label: 'Publish' },
];

export default function ProductionPage() {
  const { storyId } = useParams<{ storyId: string }>();
  const navigate = useNavigate();

  const [stories, setStories] = useState<Story[]>([]);
  const [loadingStories, setLoadingStories] = useState(true);
  const [storiesError, setStoriesError] = useState<string | null>(null);
  const [storySearch, setStorySearch] = useState('');

  const [story, setStory] = useState<EditorStory | null>(null);
  const [loadingStory, setLoadingStory] = useState(false);
  const [storyError, setStoryError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [filter, setFilter] = useState<ProductionFilter>('all');
  const [sceneSearch, setSceneSearch] = useState('');
  const [filterCounts, setFilterCounts] = useState<Record<ProductionFilter, number>>(ZERO_COUNTS);

  // Ref for scroll-into-view on the selected project row
  const selectedRowRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadingStories(true);
    getAllStories()
      .then((data) => {
        if (cancelled) return;
        setStories(data);
        if (!storyId && data.length > 0) {
          navigate(`/production/${data[0].storyId}`, { replace: true });
        }
      })
      .catch((err) => {
        if (!cancelled) setStoriesError(err.message || 'Failed to load stories');
      })
      .finally(() => {
        if (!cancelled) setLoadingStories(false);
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // If stories are already loaded but no storyId (e.g. after navigate('/production')), pick first
  useEffect(() => {
    if (!storyId && stories.length > 0 && !loadingStories) {
      navigate(`/production/${stories[0].storyId}`, { replace: true });
    }
  }, [storyId, stories, loadingStories, navigate]);

  const loadStory = useCallback(() => {
    if (!storyId) { setStory(null); return () => {}; }
    let cancelled = false;
    setLoadingStory(true);
    setStoryError(null);
    fetchEditorStory(storyId)
      .then((data) => { if (!cancelled) setStory(data); })
      .catch((err) => { if (!cancelled) setStoryError(err.message || 'Failed to load story'); })
      .finally(() => { if (!cancelled) setLoadingStory(false); });
    return () => { cancelled = true; };
  }, [storyId]);

  useEffect(() => {
    setFilter('all');
    setSceneSearch('');
    setStory(null);
    setFilterCounts(ZERO_COUNTS);
    return loadStory();
  }, [loadStory, reloadKey]);

  // Scroll selected story into view when storyId changes
  useEffect(() => {
    selectedRowRef.current?.scrollIntoView({ block: 'nearest' });
  }, [storyId]);

  const filteredStories = useMemo(() => {
    const q = storySearch.trim().toLowerCase();
    if (!q) return stories;
    return stories.filter(
      (s) => (s.title || '').toLowerCase().includes(q) || s.storyId.toLowerCase().includes(q),
    );
  }, [stories, storySearch]);

  const handleFilterCounts = useCallback((counts: Record<ProductionFilter, number>) => {
    setFilterCounts(counts);
  }, []);

  const rightPane = () => {
    if (!storyId) {
      return <div className="asset-library-loading">Select a story from the list.</div>;
    }
    if (loadingStory && !story) {
      return <div className="asset-library-loading">Loading production dashboard…</div>;
    }
    if (storyError && !story) {
      return (
        <div className="asset-library-empty">
          <div className="asset-library-empty-icon">⚠️</div>
          <h2>Could not load this story</h2>
          <p className="muted">{storyError}</p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-secondary" onClick={() => setReloadKey((k) => k + 1)}>Retry</button>
            <button className="btn btn-primary" onClick={() => navigate('/production')}>Choose another</button>
          </div>
        </div>
      );
    }
    if (story) {
      return (
        <ProductionPipeline
          key={story.storyId}
          story={story}
          onStoryChange={setStory}
          filter={filter}
          sceneSearch={sceneSearch}
          onSceneSearchChange={setSceneSearch}
          onFilterCounts={handleFilterCounts}
        />
      );
    }
    return null;
  };

  return (
    <div className="asset-library-page">
      <header className="asset-library-header">
        <div>
          <div className="asset-library-eyebrow">PRODUCTION STUDIO</div>
          <h1>Production Pipeline</h1>
          <p>Generate images and voice, then export your stories to video.</p>
        </div>
      </header>

      {storiesError && (
        <div className="asset-library-error" role="alert">
          <span>{storiesError}</span>
          <button type="button" onClick={() => setStoriesError(null)} aria-label="Dismiss">×</button>
        </div>
      )}

      {loadingStories ? (
        <div className="asset-library-loading">Loading story projects…</div>
      ) : stories.length === 0 ? (
        <div className="asset-library-empty">
          <div className="asset-library-empty-icon">🎬</div>
          <h2>No stories yet</h2>
          <p>Create a story first to start production.</p>
          <button type="button" className="btn btn-primary" onClick={() => navigate('/')}>
            Create a story
          </button>
        </div>
      ) : (
        <div className="asset-explorer">
          {/* Left sidebar: story list + filter nav */}
          <aside className="asset-explorer-sidebar">
            <div className="asset-project-panel">
              <div className="asset-project-panel-header">
                <div className="asset-tree-section-label">
                  STORY PROJECTS
                  <span className="asset-tree-section-count">{stories.length}</span>
                </div>
                <div className="asset-search asset-story-search">
                  <SearchIcon size={14} className="asset-search-icon" />
                  <input
                    type="search"
                    value={storySearch}
                    onChange={(e) => setStorySearch(e.target.value)}
                    placeholder="Search stories…"
                    aria-label="Search story projects"
                  />
                </div>
              </div>
              <div className="asset-project-list">
                {filteredStories.length === 0 && (
                  <p className="asset-folder-empty">No stories match "{storySearch}".</p>
                )}
                {filteredStories.map((s) => (
                  <button
                    type="button"
                    key={s.storyId}
                    ref={s.storyId === storyId ? selectedRowRef : undefined}
                    className={`asset-project-item ${s.storyId === storyId ? 'active' : ''}`}
                    onClick={() => navigate(`/production/${s.storyId}`)}
                  >
                    <span className="asset-project-icon">🎬</span>
                    <span className="asset-project-copy">
                      <strong>{s.title || 'Untitled story'}</strong>
                      <small>{s.storyId}</small>
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {storyId && (
              <div className="asset-folder-navigation">
                <div className="asset-tree-section-label">PRODUCTION</div>
                {FILTER_OPTS.map((f) => (
                  <button
                    type="button"
                    key={f.id}
                    className={`asset-tree-row root ${filter === f.id ? 'active' : ''}`}
                    onClick={() => setFilter(f.id)}
                  >
                    <span className="asset-tree-icon">{f.icon}</span>
                    <span className="asset-tree-name">{f.label}</span>
                    <span className="asset-tree-count">{filterCounts[f.id]}</span>
                  </button>
                ))}
              </div>
            )}
          </aside>

          {/* Right main pane */}
          <main className="asset-explorer-main">
            {rightPane()}
          </main>
        </div>
      )}
    </div>
  );
}
