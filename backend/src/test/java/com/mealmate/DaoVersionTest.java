package com.mealmate;

import com.mealmate.domain.AppSetting;
import com.mealmate.repo.Dao;
import com.mealmate.service.SettingsService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Cache-version semantics: snapshots describe committed data, so the version
 * advances once after a committing write transaction, never mid-transaction,
 * never for a rollback, and never for token bookkeeping rows.
 */
class DaoVersionTest extends TestSupport {
    @Autowired Dao dao;
    @Autowired PlatformTransactionManager txManager;

    private TransactionTemplate tx() { return new TransactionTemplate(txManager); }

    @Test
    void versionAdvancesOnceAfterCommitNotPerStatement() {
        long before = dao.version();
        tx().executeWithoutResult(status -> {
            dao.update("update AppSetting s set s.value=s.value where s.key=?1", SettingsService.CLOSE_DAY);
            dao.update("update AppSetting s set s.value=s.value where s.key=?1", SettingsService.CLOSE_DAY);
            assertEquals(before, dao.version(),
                    "cached snapshots must stay valid until the write transaction commits");
        });
        assertEquals(before + 1, dao.version());
    }

    @Test
    void rolledBackWriteDoesNotInvalidateCaches() {
        long before = dao.version();
        assertThrows(IllegalStateException.class, () -> tx().executeWithoutResult(status -> {
            dao.update("update AppSetting s set s.value=s.value where s.key=?1", SettingsService.CLOSE_DAY);
            throw new IllegalStateException("boom");
        }));
        assertEquals(before, dao.version());
    }

    @Test
    void tokenBookkeepingWritesDoNotInvalidateBootstrapCaches() {
        long before = dao.version();
        tx().executeWithoutResult(status -> {
            dao.updateInternal("update AppSetting s set s.value=s.value where s.key=?1", SettingsService.CLOSE_DAY);
            AppSetting setting = dao.one(AppSetting.class,
                    "select s from AppSetting s where s.key=?1", SettingsService.CLOSE_DAY);
            assertNotNull(setting);
            dao.saveInternal(setting);
            dao.updateInternal("update RefreshToken t set t.revoked=t.revoked where t.revoked=true");
        });
        assertEquals(before, dao.version());
    }
}
