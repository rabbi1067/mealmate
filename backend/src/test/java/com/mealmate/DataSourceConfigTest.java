package com.mealmate;

import com.mealmate.config.DataSourceConfig;
import com.mealmate.config.DataSourceConfig.ParsedDatabaseUrl;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

/** Supabase DATABASE_URL parsing: pooler, direct, encoded passwords, SSL. */
class DataSourceConfigTest {

    @Test
    void supabaseTransactionPooler() {
        ParsedDatabaseUrl p = DataSourceConfig.parseDatabaseUrl(
                "postgresql://postgres.abcdefghijklmnopqrst:s3cret@aws-0-ap-south-1.pooler.supabase.com:6543/postgres");
        assertEquals("aws-0-ap-south-1.pooler.supabase.com", p.host());
        assertEquals(6543, p.port());
        assertEquals("postgres.abcdefghijklmnopqrst", p.username());
        assertEquals("s3cret", p.password());
        assertTrue(p.jdbcUrl().startsWith(
                "jdbc:postgresql://aws-0-ap-south-1.pooler.supabase.com:6543/postgres?"), p.jdbcUrl());
        assertTrue(p.jdbcUrl().contains("sslmode=require"), p.jdbcUrl());
        assertTrue(p.jdbcUrl().contains("prepareThreshold=0"), p.jdbcUrl());
        assertTrue(p.jdbcUrl().contains("socketTimeout=20"), p.jdbcUrl());
        assertTrue(p.jdbcUrl().contains("tcpKeepAlive=true"), p.jdbcUrl());
        assertFalse(p.jdbcUrl().contains("s3cret"), "credentials must not be in the JDBC URL");
    }

    @Test
    void supabaseDirectConnection() {
        ParsedDatabaseUrl p = DataSourceConfig.parseDatabaseUrl(
                "postgresql://postgres:s3cret@db.abcdefghijklmnopqrst.supabase.co:5432/postgres");
        assertEquals("db.abcdefghijklmnopqrst.supabase.co", p.host());
        assertEquals(5432, p.port());
        assertEquals("postgres", p.username());
        assertTrue(p.jdbcUrl().contains("sslmode=require"), p.jdbcUrl());
        assertTrue(p.jdbcUrl().contains("prepareThreshold=0"), p.jdbcUrl());
    }

    @Test
    void percentEncodedPasswordAndLiteralPlus() {
        // p%40ss%3Aw%2Brd+x  ->  p@ss:w+rd+x  ('+' stays a plus in URI userinfo)
        ParsedDatabaseUrl p = DataSourceConfig.parseDatabaseUrl(
                "postgresql://postgres.ref:p%40ss%3Aw%2Brd+x@aws-0-eu-west-1.pooler.supabase.com:6543/postgres");
        assertEquals("p@ss:w+rd+x", p.password());
    }

    @Test
    void existingQueryParamsAreKeptAndNotDuplicated() {
        ParsedDatabaseUrl p = DataSourceConfig.parseDatabaseUrl(
                "postgres://postgres:pw@db.ref.supabase.co:5432/postgres?sslmode=verify-full&prepareThreshold=5");
        assertTrue(p.jdbcUrl().contains("sslmode=verify-full"), p.jdbcUrl());
        assertTrue(p.jdbcUrl().contains("prepareThreshold=5"), p.jdbcUrl());
        assertEquals(1, p.jdbcUrl().split("sslmode=").length - 1, p.jdbcUrl());
    }

    @Test
    void localPostgresGetsNoSslAndDefaultPortAndDb() {
        ParsedDatabaseUrl p = DataSourceConfig.parseDatabaseUrl("postgresql://mealmate:pw@localhost");
        assertEquals(5432, p.port());
        assertTrue(p.jdbcUrl().contains("/postgres?"), p.jdbcUrl());
        assertTrue(p.jdbcUrl().contains("sslmode=disable"), p.jdbcUrl());
    }

    @Test
    void jdbcUrlPassthroughGetsPoolerParams() {
        ParsedDatabaseUrl p = DataSourceConfig.parseDatabaseUrl(
                "jdbc:postgresql://aws-0-ap-south-1.pooler.supabase.com:6543/postgres");
        assertEquals(6543, p.port());
        assertNull(p.username());
        assertTrue(p.jdbcUrl().contains("sslmode=require"), p.jdbcUrl());
        assertTrue(p.jdbcUrl().contains("prepareThreshold=0"), p.jdbcUrl());
    }

    @Test
    void rejectsNonPostgresScheme() {
        IllegalStateException e = assertThrows(IllegalStateException.class,
                () -> DataSourceConfig.parseDatabaseUrl("mysql://user:pw@host:3306/db"));
        assertTrue(e.getMessage().contains("postgresql://"), e.getMessage());
        assertFalse(e.getMessage().contains("pw@"), "error must not leak credentials");
    }
}
