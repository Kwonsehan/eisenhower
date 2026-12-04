-- ============================================================
-- 007_create_projects.sql
-- 아이젠하워 매트릭스 앱 - 사업(프로젝트) 분류 추가
--
-- 역할:
-- 1) 사업 목록을 담는 projects 테이블을 만듭니다. (이름, 색상)
-- 2) 할 일(tasks)에 "어느 사업의 일인지"를 가리키는 project_id 칸을 추가합니다.
--    비워 두면 "미분류"입니다. 기존 할 일은 모두 미분류로 남습니다.
--
-- 실행 방법:
-- Supabase 대시보드 → SQL Editor → 이 내용 전체 붙여넣기 → Run
-- 고칠 곳이 없습니다. 여러 번 실행해도 안전합니다.
-- ============================================================

-- 1. 사업 목록 테이블
CREATE TABLE IF NOT EXISTS public.projects (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  name        TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 40),  -- 사업 이름
  color       TEXT NOT NULL DEFAULT '#6b7280',                                  -- 표시 색상 (#RRGGBB)
  sort_order  INT  NOT NULL DEFAULT 0,                                          -- 표시 순서
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. 보안 설정: 내 사업은 나만 볼 수 있게 합니다.
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "본인 사업 조회" ON public.projects;
DROP POLICY IF EXISTS "본인 사업 추가" ON public.projects;
DROP POLICY IF EXISTS "본인 사업 수정" ON public.projects;
DROP POLICY IF EXISTS "본인 사업 삭제" ON public.projects;

CREATE POLICY "본인 사업 조회" ON public.projects FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "본인 사업 추가" ON public.projects FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "본인 사업 수정" ON public.projects FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "본인 사업 삭제" ON public.projects FOR DELETE USING (auth.uid() = user_id);

-- 3. 같은 이름의 사업을 두 번 만들지 못하게 합니다. (대소문자 구분 없음)
CREATE UNIQUE INDEX IF NOT EXISTS projects_user_name_idx
  ON public.projects (user_id, lower(name));

-- 4. 할 일에 사업 칸 추가
--    사업을 삭제하면 그 사업의 할 일은 지워지지 않고 "미분류"로 돌아갑니다.
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.tasks.project_id IS '이 할 일이 속한 사업 (projects.id). 비어 있으면 미분류';

-- 5. 사업별 조회 성능을 위한 인덱스
CREATE INDEX IF NOT EXISTS tasks_project_idx ON public.tasks (user_id, project_id);

-- 6. 결과 확인 (실행하면 아래 한 줄이 표시됩니다)
SELECT
  EXISTS (SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'projects') AS "사업 테이블 생성됨",
  EXISTS (SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'tasks' AND column_name = 'project_id') AS "할 일에 사업 칸 추가됨";
