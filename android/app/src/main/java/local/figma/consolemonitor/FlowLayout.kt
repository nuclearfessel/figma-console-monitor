package local.figma.consolemonitor

import android.content.Context
import android.util.AttributeSet
import android.util.TypedValue
import android.view.ViewGroup

/** Simple wrap row used for desktop-matching status chips (4dp rounded tags). */
class FlowLayout @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
) : ViewGroup(context, attrs) {

    private val gap = TypedValue.applyDimension(
        TypedValue.COMPLEX_UNIT_DIP, 6f, resources.displayMetrics
    ).toInt()

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val maxWidth = MeasureSpec.getSize(widthMeasureSpec) - paddingLeft - paddingRight
        var x = 0
        var y = 0
        var rowHeight = 0
        var usedHeight = 0

        for (i in 0 until childCount) {
            val child = getChildAt(i)
            if (child.visibility == GONE) continue
            measureChild(child, widthMeasureSpec, heightMeasureSpec)
            val cw = child.measuredWidth
            val ch = child.measuredHeight
            if (x > 0 && x + cw > maxWidth) {
                x = 0
                y += rowHeight + gap
                rowHeight = 0
            }
            x += cw + gap
            rowHeight = maxOf(rowHeight, ch)
            usedHeight = y + rowHeight
        }

        val height = usedHeight + paddingTop + paddingBottom
        setMeasuredDimension(
            MeasureSpec.getSize(widthMeasureSpec),
            resolveSize(height, heightMeasureSpec)
        )
    }

    override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
        val maxWidth = r - l - paddingLeft - paddingRight
        var x = paddingLeft
        var y = paddingTop
        var rowHeight = 0

        for (i in 0 until childCount) {
            val child = getChildAt(i)
            if (child.visibility == GONE) continue
            val cw = child.measuredWidth
            val ch = child.measuredHeight
            if (x > paddingLeft && x + cw > paddingLeft + maxWidth) {
                x = paddingLeft
                y += rowHeight + gap
                rowHeight = 0
            }
            child.layout(x, y, x + cw, y + ch)
            x += cw + gap
            rowHeight = maxOf(rowHeight, ch)
        }
    }
}
