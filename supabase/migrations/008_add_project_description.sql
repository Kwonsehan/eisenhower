-- ============================================================
-- 008_add_project_description.sql
-- 아이젠하워 매트릭스 앱 - 사업(프로젝트) 설명 칸 추가
--
-- 역할:
-- 사업마다 "이 사업이 하는 일"을 적어 두는 설명 칸을 추가합니다.
-- 사업 관리 창에서 입력하며, 할 일을 자동으로 분류하는 도구가 참고합니다.
--
-- 실행 방법:
-- Supabase 대시보드 → SQL Editor → 이 내용 전체 붙여넣기 → Run
-- 여러 번 실행해도 안전합니다.
-- ============================================================

-- 1. 설명 칸 (최대 500자)
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';

COMMENT ON COLUMN public.projects.description IS '이 사업이 하는 일과 자주 나오는 업무 (자동 분류 참고용)';

-- 2. 길이 제한
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'projects_description_length') THEN
    ALTER TABLE public.projects
      ADD CONSTRAINT projects_description_length CHECK (char_length(description) <= 500);
  END IF;
END $$;
