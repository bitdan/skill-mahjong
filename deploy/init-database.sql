-- 在服务器上执行（把 CHANGE_ME 换成强密码，并同步写进 /docker/skill-mahjong/.env）：
--   docker exec -i postgres-db psql -U root -d postgres < init-database.sql
-- 单个账号：拥有 skill_mahjong 库，既执行迁移也负责运行。
CREATE ROLE skill_mahjong LOGIN PASSWORD 'CHANGE_ME';
CREATE DATABASE skill_mahjong OWNER skill_mahjong ENCODING 'UTF8' TEMPLATE template0;
-- 只允许这个账号连这个库，其他普通账号默认的 CONNECT 权限收回。
REVOKE CONNECT ON DATABASE skill_mahjong FROM PUBLIC;
